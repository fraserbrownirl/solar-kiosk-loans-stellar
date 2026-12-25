ALTER TABLE loans ADD COLUMN data_source TEXT NOT NULL DEFAULT 'vrm';
ALTER TABLE loans ADD CONSTRAINT loans_data_source_check CHECK (data_source IN ('vrm', 'simulation'));
