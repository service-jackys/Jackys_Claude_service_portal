-- Delivery & Installation: a CLUBBED job. One ERP delivery note that covers several salesmen
-- (and, for Delivery only / Installation only, possibly several customers) is entered once as a
-- clubbed job. Each line carries its own salesman and customer; the note's once-only transport
-- or delivery charge is split equally across the salesmen at completion (trip_share, stored on
-- the first line of each salesman's group), so each salesman's trip falls in his own day under
-- the same 2-highest-charges daily cap. Normal jobs are untouched: clubbed = false, no line
-- salesman, no trip share. Line revenue and job totals are unchanged by the split.

ALTER TABLE di_jobs ADD COLUMN clubbed boolean NOT NULL DEFAULT false;

ALTER TABLE di_job_lines
  ADD COLUMN salesman text,
  ADD COLUMN cust_code text,
  ADD COLUMN customer_name text,
  ADD COLUMN customer_type text CHECK (customer_type IN ('B2B', 'B2C')),
  ADD COLUMN trip_share numeric(14, 2);

CREATE OR REPLACE VIEW di_job_trip_cap AS
WITH rules AS (
  SELECT daily_cap, delivery_only_cap, mixed_invoice_transport, max_trips::int AS max_trips
    FROM di_transport_rules WHERE id = 1
  UNION ALL
  SELECT true, false, true, 2
   WHERE NOT EXISTS (SELECT 1 FROM di_transport_rules WHERE id = 1)
),
jobs AS (
  SELECT d.id AS job_id, d.service_date, d.salesman, d.delivery_note_ref, d.clubbed,
         COALESCE(sum(l.qty) FILTER (WHERE l.txn_type = 'CSIDI'), 0) AS csidi_qty,
         COALESCE(sum(l.transport) FILTER (WHERE l.txn_type = 'CSIDI'), 0) AS csidi_transport,
         COALESCE(sum(l.charge) FILTER (WHERE l.txn_type = 'CSIDO'), 0) AS csido_charge,
         (array_agg(l.id ORDER BY l.line_no)
            FILTER (WHERE l.txn_type = 'CSIDI' AND COALESCE(l.transport, 0) > 0))[1] AS csidi_line,
         (array_agg(l.id ORDER BY l.line_no)
            FILTER (WHERE l.txn_type = 'CSIDO' AND COALESCE(l.charge, 0) > 0))[1] AS csido_line
    FROM di_jobs d JOIN di_job_lines l ON l.job_id = d.id
   WHERE d.status = 'Completed'
   GROUP BY d.id
),
trips AS (
  SELECT j.*,
         CASE WHEN j.csidi_transport > 0 THEN 'installation'
              WHEN j.csidi_qty > 0 AND j.csido_charge > 0 THEN 'installation'
              WHEN j.csido_charge > 0 THEN 'delivery' END AS kind,
         CASE WHEN j.csidi_transport > 0 THEN 'CSIDI'
              WHEN j.csido_charge > 0 THEN 'CSIDO' END AS carrier,
         CASE WHEN j.csidi_transport > 0 THEN j.csidi_line ELSE j.csido_line END AS carrier_line,
         CASE WHEN j.csidi_transport > 0 THEN j.csidi_transport ELSE j.csido_charge END AS stored_total
    FROM jobs j
   WHERE j.csidi_transport > 0 OR j.csido_charge > 0
),
-- One trip per job, or for a clubbed job one trip per salesman with his share of the charge.
parts AS (
  SELECT t.job_id, t.salesman AS part_salesman, t.stored_total AS stored_charge
    FROM trips t WHERE NOT t.clubbed
  UNION ALL
  SELECT t.job_id, l.salesman, COALESCE(sum(l.trip_share), 0)
    FROM trips t JOIN di_job_lines l ON l.job_id = t.job_id
   WHERE t.clubbed AND l.salesman IS NOT NULL
   GROUP BY t.job_id, l.salesman
),
priced AS (
  SELECT t.job_id, t.service_date, p.part_salesman AS salesman, t.delivery_note_ref, t.clubbed,
         t.csidi_qty, t.kind, t.carrier, t.carrier_line, p.stored_charge,
         r.daily_cap, r.delivery_only_cap, r.max_trips,
         -- Mixed-invoice transport OFF: a note with 1 installed unit plus delivery-only items pays nothing extra.
         CASE WHEN t.kind = 'installation' AND t.carrier = 'CSIDO' AND t.csidi_qty <= 1
                   AND NOT r.mixed_invoice_transport THEN 0
              ELSE p.stored_charge END AS trip_charge
    FROM trips t JOIN parts p ON p.job_id = t.job_id CROSS JOIN rules r
),
ranked AS (
  SELECT p.*,
         (p.daily_cap AND p.trip_charge > 0
            AND (p.kind = 'installation' OR (p.kind = 'delivery' AND p.delivery_only_cap))) AS capped
    FROM priced p
)
SELECT r.job_id, r.service_date, r.salesman, r.delivery_note_ref, r.kind, r.carrier, r.carrier_line,
       r.stored_charge, r.trip_charge, r.max_trips, r.capped,
       CASE WHEN r.capped THEN row_number() OVER (
              PARTITION BY r.capped, r.service_date, lower(btrim(COALESCE(r.salesman, '')))
              ORDER BY r.trip_charge DESC,
                       CASE WHEN btrim(COALESCE(r.delivery_note_ref, '')) ~ '^[0-9]+$'
                            THEN lpad(btrim(r.delivery_note_ref), 30, '0')
                            ELSE lower(btrim(COALESCE(r.delivery_note_ref, ''))) END,
                       r.job_id) END AS trip_rank
  FROM ranked r;

-- A clubbed job has one carrier line but several trips: the removed amounts add up on that line.
CREATE OR REPLACE VIEW di_line_effective AS
SELECT l.id AS line_id, l.job_id, COALESCE(l.revenue, 0) AS stored_revenue,
       GREATEST(COALESCE(l.revenue, 0) - COALESCE(x.removed, 0), 0) AS effective_revenue,
       COALESCE(x.removed, 0) AS removed_amount,
       x.trip_rank, x.max_trips, x.trip_charge, x.kind AS trip_kind, x.charged AS trip_charged,
       (COALESCE(x.removed, 0) > 0) AS transport_removed
  FROM di_job_lines l
  JOIN di_jobs d ON d.id = l.job_id AND d.status = 'Completed'
  LEFT JOIN (
    SELECT c.carrier_line,
           min(c.trip_rank) AS trip_rank, max(c.max_trips) AS max_trips,
           sum(c.trip_charge) AS trip_charge, min(c.kind) AS kind,
           bool_and(NOT c.capped OR c.trip_rank <= c.max_trips) AS charged,
           sum(c.stored_charge
               - CASE WHEN (NOT c.capped OR c.trip_rank <= c.max_trips) THEN c.trip_charge ELSE 0 END) AS removed
      FROM di_job_trip_cap c
     GROUP BY c.carrier_line
  ) x ON x.carrier_line = l.id;
