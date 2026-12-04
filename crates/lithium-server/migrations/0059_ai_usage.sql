-- What a model costs: its prices (US dollars per million tokens; none: unknown) and the tokens
-- its calls used, per month (YYYY-MM).
ALTER TABLE ai_models ADD COLUMN price_input REAL;
ALTER TABLE ai_models ADD COLUMN price_output REAL;
CREATE TABLE ai_usage (
    model_id INTEGER NOT NULL REFERENCES ai_models (id) ON DELETE CASCADE,
    month TEXT NOT NULL,
    calls INTEGER NOT NULL DEFAULT 0,
    input_tokens INTEGER NOT NULL DEFAULT 0,
    output_tokens INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (model_id, month)
);
