import * as Joi from 'joi';

export const envValidationSchema = Joi.object({
  NODE_ENV: Joi.string()
    .valid('development', 'production', 'test')
    .default('development'),
  PORT: Joi.number().port().default(3000),
  MONGODB_URI: Joi.string().uri({ scheme: ['mongodb', 'mongodb+srv'] }).required(),
  JWT_ACCESS_SECRET: Joi.string().min(32).required(),
  JWT_REFRESH_SECRET: Joi.string().min(32).required(),
  OTP_HASH_SECRET: Joi.string().min(32).required(),
  EMAIL_PROVIDER: Joi.string().valid('resend', 'brevo').required(),
  RESEND_API_KEY: Joi.when('EMAIL_PROVIDER', {
    is: 'resend',
    then: Joi.string().min(1).required(),
    otherwise: Joi.string().allow('').optional(),
  }),
  BREVO_API_KEY: Joi.when('EMAIL_PROVIDER', {
    is: 'brevo',
    then: Joi.string().min(1).required(),
    otherwise: Joi.string().allow('').optional(),
  }),
  EMAIL_FROM: Joi.string().email().required(),
  EMAIL_FROM_NAME: Joi.string().trim().min(1).required(),
  CORS_ORIGINS: Joi.string().default('http://localhost:3000'),
  TRUST_PROXY: Joi.boolean().default(false),
  FIREBASE_SERVICE_ACCOUNT_JSON: Joi.string().allow('').optional(),
  GOOGLE_SHEET_ID: Joi.string().allow('').optional(),
  GOOGLE_SHEET_SYNC_INTERVAL_MS: Joi.number().integer().min(60000).default(300000),
});
