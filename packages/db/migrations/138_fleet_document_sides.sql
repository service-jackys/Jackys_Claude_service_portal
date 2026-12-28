-- Front and back for two-sided cards, and driving licences kept against the driver.
ALTER TABLE fleet_documents
  ALTER COLUMN vehicle_id DROP NOT NULL,
  ADD COLUMN driver_id bigint REFERENCES fleet_drivers (id) ON DELETE CASCADE,
  ADD COLUMN side text CHECK (side IN ('front', 'back'));

ALTER TABLE fleet_documents DROP CONSTRAINT fleet_documents_doc_type_check;
ALTER TABLE fleet_documents
  ADD CONSTRAINT fleet_documents_doc_type_check
    CHECK (doc_type IN ('mulkiya', 'insurance', 'inspection', 'invoice', 'other', 'licence')),
  ADD CONSTRAINT fleet_documents_owner_check
    CHECK ((doc_type = 'licence' AND driver_id IS NOT NULL AND vehicle_id IS NULL)
      OR (doc_type <> 'licence' AND vehicle_id IS NOT NULL AND driver_id IS NULL));

CREATE INDEX fleet_documents_driver_idx ON fleet_documents (driver_id, id);

-- The Mulkiya photo already shown for each vehicle becomes its front.
UPDATE fleet_documents SET side = 'front'
WHERE id IN (SELECT max(id) FROM fleet_documents WHERE doc_type = 'mulkiya' GROUP BY vehicle_id);
