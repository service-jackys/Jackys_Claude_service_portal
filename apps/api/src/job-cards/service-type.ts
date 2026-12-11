// The automatic service charge of a service job card: the model's service type and the warranty
// status pick a line of the live Rate card (all rates are VAT-inclusive). Pure functions so the
// rules can be unit-tested without a database. A type or warranty with no Rate card line gives
// null: the charge is then left as typed (never guessed).
import type { ServiceType } from '../../../../packages/db/src/model-service-types.js';

export type RateCardSection = {
  key?: string;
  label?: string;
  activities: { name: string; rate: number }[];
};

/** "MDA – Standard", "MDA Standard" and "mda-standard" all become "mdastandard". */
function squash(name: string): string {
  return name
    .toLowerCase()
    .replace(/[\s‐-―−-]+/g, '')
    .trim();
}

const WANTED: Record<ServiceType, { inWarranty: string | null; outWarranty: string | null }> = {
  SDA: { inWarranty: 'sda', outWarranty: 'sda' },
  'MDA Standard': { inWarranty: 'mdastandard', outWarranty: 'mdastandard' },
  // In warranty the channel pays the standard MDA line; out of warranty Built-in has its own line.
  'MDA Built-in': { inWarranty: 'mdastandard', outWarranty: 'mdabuiltin' },
  'MDA Gas charging': { inWarranty: 'mdagascharging', outWarranty: null },
  AC: { inWarranty: null, outWarranty: null },
};

function isWarrantySection(section: RateCardSection): boolean {
  const text = `${section.key ?? ''} ${section.label ?? ''}`.toLowerCase();
  return !/non[-_ ]?warranty|3rd party|customer paying/.test(text) && /warranty/.test(text);
}
function isNonWarrantySection(section: RateCardSection): boolean {
  return /non[-_ ]?warranty|customer paying/.test(
    `${section.key ?? ''} ${section.label ?? ''}`.toLowerCase(),
  );
}

/** The Rate card amount (AED, incl. VAT) for a service type and warranty, or null when there is none. */
export function serviceChargeRate(
  sections: RateCardSection[] | null | undefined,
  serviceType: ServiceType | null | undefined,
  warranty: 'In Warranty' | 'Out Warranty' | null | undefined,
): number | null {
  if (!sections || !serviceType || !warranty) return null;
  const wanted = WANTED[serviceType]?.[warranty === 'In Warranty' ? 'inWarranty' : 'outWarranty'];
  if (!wanted) return null;
  const matches = warranty === 'In Warranty' ? isWarrantySection : isNonWarrantySection;
  const find = (name: string, sectionMatches: (s: RateCardSection) => boolean): number | null => {
    for (const section of sections) {
      if (!sectionMatches(section)) continue;
      for (const activity of section.activities ?? []) {
        if (squash(String(activity.name)) === name) {
          const rate = Number(activity.rate);
          return Number.isFinite(rate) ? rate : null;
        }
      }
    }
    return null;
  };
  const found = find(wanted, matches);
  if (found !== null || warranty === 'In Warranty') return found;
  // Out of warranty with no Non-Warranty line for a major appliance: keep billing the warranty-list
  // MDA line, as the portal did before service types, rather than leaving the charge at 0.
  if (serviceType === 'MDA Standard' || serviceType === 'MDA Built-in') {
    return find(WANTED[serviceType].inWarranty ?? '', isWarrantySection);
  }
  return null;
}

/** The type a job falls back to when its model has none on file: the stock main group. */
export function fallbackServiceType(mainGroup: string | null | undefined): ServiceType | null {
  const group = (mainGroup ?? '').trim().toUpperCase();
  if (group === 'MDA') return 'MDA Standard';
  if (group === 'SDA') return 'SDA';
  return null;
}
