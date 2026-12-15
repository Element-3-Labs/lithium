-- Whether a person may use the server's AI models for the assistant; null: local accounts yes, friends no.
ALTER TABLE users ADD COLUMN server_ai BOOLEAN;
