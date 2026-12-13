-- Workflow item #12 down: drops the medication-list review record added in 0082. The runs are an organisational record of
-- a review having happened; dropping the table loses that history, so this runs only as a deliberate rollback.
SET LOCAL lock_timeout = '2s';
SET LOCAL statement_timeout = '30s';

DROP TABLE medication_list_reviews;
