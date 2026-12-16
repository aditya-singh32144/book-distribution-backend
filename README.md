# Book Distribution App — Auth, Users & Centres Backend

NestJS (TypeScript strict) + MongoDB/Mongoose REST API for **Email OTP registration, login, sessions, user profile, and centres** for the *Book Distribution* Flutter app.

> **Base prefix:** All routes are served under `/api` (e.g. `https://your-service.onrender.com/api`).

---

## 1. Prerequisites

- Node.js **20+** and npm
- A MongoDB database (free **MongoDB Atlas M0** cluster recommended)
- An email provider account: **Resend** (`EMAIL_PROVIDER=resend`) or **Brevo** (`EMAIL_PROVIDER=brevo`)

---

## 2. MongoDB Atlas Setup (Free Tier)

1. **Create a free cluster:**
   - Sign in to [MongoDB Atlas](https://cloud.mongodb.com/).
   - Click **Build a Database** -> choose **M0 FREE** -> select a nearby region (e.g., Mumbai `ap-south-1`) -> click **Create**.
2. **Create a database user:**
   - Go to **Security -> Database Access -> Add New Database User**.
   - Choose **Password** authentication, enter a username (e.g. `bookdist_app`) and a strong password (avoid unescaped `@`, `:`, `/` or URL-encode them).
   - Under **Database User Privileges**, grant **Read and write to any database** (or restrict to the `book_distribution` database).
3. **Configure Network Access:**
   - Go to **Security -> Network Access -> Add IP Address**.
   - For local development, click **Add Current IP Address**.
   - For Render/Railway (which use dynamic outbound IPs unless static IPs are configured), add `0.0.0.0/0` (Allow Access from Anywhere) and rely on your strong database password and TLS.
4. **Get the connection string (`MONGODB_URI`):**
   - Go to **Deployment -> Database -> Connect -> Drivers**.
   - Copy the `mongodb+srv://...` URI, replace `<password>` with your database user's password, and add the database name before `?`:
     ```text
     mongodb+srv://bookdist_app:YOUR_PASSWORD@cluster0.xxxxx.mongodb.net/book_distribution?retryWrites=true&w=majority
     ```

---

## 3. Email Provider Setup (Choose Resend OR Brevo)

Only the provider selected by `EMAIL_PROVIDER` (`resend` or `brevo`) is used.

### Option A: Resend (`EMAIL_PROVIDER=resend`)

1. Create an account at [resend.com](https://resend.com/).
2. Go to **API Keys -> Create API Key**, give it **Sending access**, and copy the key (`re_...`) into `RESEND_API_KEY`.
3. **Official Resend recipient & domain rules (current):**
   - With the default onboarding sender `onboarding@resend.dev`, Resend **only allows sending testing emails to the account's own registered email address**. Sending to any other recipient without a verified domain fails with HTTP `403`.
   - To send OTPs to devotees (any recipient email address), you **must add and verify your own domain (or subdomain, e.g. `mail.yourdomain.com`)** in **Domains -> Add Domain**:
     - Add the **SPF**, **DKIM**, and **MX/CNAME** DNS records shown by Resend to your domain's DNS provider.
     - Wait for DNS verification to show **Verified**, then set `EMAIL_FROM` to an address on that verified domain (e.g., `noreply@mail.yourdomain.com`).

### Option B: Brevo (`EMAIL_PROVIDER=brevo`)

1. Create an account at [brevo.com](https://www.brevo.com/).
2. Go to **SMTP & API -> API Keys -> Generate a new API key**, and copy the key (`xkeysib-...`) into `BREVO_API_KEY`.
3. **Official Brevo recipient & sender rules (current):**
   - The **Free plan** enforces a **300 emails/day** account ceiling (shared across transactional and marketing emails).
   - You must **verify a sender address** (via confirmation link/OTP in **Senders, Domains & Dedicated IPs -> Senders**) or **authenticate your domain** via DNS records (**DKIM**, **SPF**, and **DMARC** as shown in Brevo) before sending transactional emails. Set `EMAIL_FROM` to that verified sender/domain address.

---

## 4. Environment Variables (`backend/.env`)

Copy `backend/.env.example` to `backend/.env` and fill in every required value (the server validates all variables with Joi at startup and refuses to start if any required variable is missing or invalid):

```bash
cd backend
cp .env.example .env
```

Generate three distinct 32+ character secrets:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

| Variable | Required | Description |
| --- | --- | --- |
| `NODE_ENV` | Yes | `development`, `test`, or `production` |
| `PORT` | Yes | HTTP port (default `3000`; Render/Railway sets this automatically) |
| `MONGODB_URI` | Yes | MongoDB Atlas / MongoDB connection string |
| `JWT_ACCESS_SECRET` | Yes | Min 32 chars, used to sign 15-min access JWTs |
| `JWT_REFRESH_SECRET` | Yes | Min 32 chars, used to sign 90-day refresh JWTs |
| `OTP_HASH_SECRET` | Yes | Min 32 chars, HMAC-SHA256 secret for OTP hashes |
| `EMAIL_PROVIDER` | Yes | `resend` or `brevo` |
| `RESEND_API_KEY` | When `EMAIL_PROVIDER=resend` | Resend API key |
| `BREVO_API_KEY` | When `EMAIL_PROVIDER=brevo` | Brevo API key |
| `EMAIL_FROM` | Yes | Verified sender email address |
| `EMAIL_FROM_NAME` | Yes | Sender display name (e.g. `Book Distribution`) |
| `CORS_ORIGINS` | Yes | Comma-separated allowed origins (e.g. `http://localhost:3000`) |
| `TRUST_PROXY` | Yes | `true` in production behind Render/Railway proxy, `false` locally |
| `FIREBASE_SERVICE_ACCOUNT_JSON` | Optional | Minified single-line JSON of Firebase service account for `POST /api/auth/firebase-token` |

> **Never commit `backend/.env` or secrets.**

---

## 5. Run Locally & Run Tests

```bash
cd backend
npm install

# Development server with watch mode
npm run start:dev

# Production build check
npm run build

# End-to-end test suite (Jest + Supertest + MongoMemoryReplSet, mocked mail provider)
npm test
```

---

## 6. Deploy to Render or Railway

### Render
1. Push the `backend-auth` branch to GitHub/GitLab.
2. In [Render](https://render.com/), create a **New Web Service** connected to your repo.
3. Set:
   - **Root Directory:** `backend`
   - **Build Command:** `npm ci && npm run build`
   - **Start Command:** `npm run start:prod`
4. Add all environment variables from Section 4 (`NODE_ENV=production`, `TRUST_PROXY=true`, `MONGODB_URI`, secrets, email config, and `FIREBASE_SERVICE_ACCOUNT_JSON` if using Firestore custom tokens).
5. Once deployed, Render gives an HTTPS URL such as `https://book-distribution-auth.onrender.com`.

### Railway
1. In [Railway](https://railway.app/), create a **New Project -> Deploy from GitHub repo**.
2. Set **Root Directory** to `backend`, **Build Command** to `npm ci && npm run build`, and **Start Command** to `npm run start:prod`.
3. Add all environment variables from Section 4 (`NODE_ENV=production`, `TRUST_PROXY=true`, etc.) and generate a public domain under **Settings -> Networking**.

### Flutter `API_BASE_URL`
Use your deployed HTTPS URL with `/api`:
```text
API_BASE_URL=https://your-service.onrender.com/api
```

---

## 7. API `curl` Examples

Set `BASE_URL` first:
```bash
export BASE_URL="http://localhost:3000/api"
```

### Health check
```bash
curl -s "$BASE_URL/health"
```

### 1. Send registration email OTP
```bash
curl -i -X POST "$BASE_URL/auth/send-email-otp" \
  -H "Content-Type: application/json" \
  -d '{
    "fullName": "राम दास",
    "email": "ram.das@example.com"
  }'
```

### 2. Verify registration email OTP
```bash
curl -i -X POST "$BASE_URL/auth/verify-email-otp" \
  -H "Content-Type: application/json" \
  -d '{
    "email": "ram.das@example.com",
    "otp": "123456"
  }'
```

### 3. Validate a centre code
```bash
curl -i -X POST "$BASE_URL/centres/validate-code" \
  -H "Content-Type: application/json" \
  -d '{
    "code": "ABC234"
  }'
```

### 4a. Register (Create a new centre -> becomes `admin`)
```bash
curl -i -X POST "$BASE_URL/auth/register" \
  -H "Content-Type: application/json" \
  -d '{
    "fullName": "राम दास",
    "email": "ram.das@example.com",
    "mobileNumber": "+91 9876543210",
    "address": {
      "houseNumber": "12B",
      "street": "Bhakti Marg",
      "area": "Vrindavan Enclave",
      "city": "Mathura",
      "state": "Uttar Pradesh",
      "pinCode": "281121",
      "country": "India"
    },
    "password": "Password1",
    "confirmPassword": "Password1",
    "centre": {
      "mode": "create",
      "name": "Vrindavan Temple Centre"
    }
  }'
```

### 4b. Register (Join an existing centre -> becomes `devotee`)
```bash
curl -i -X POST "$BASE_URL/auth/register" \
  -H "Content-Type: application/json" \
  -d '{
    "fullName": "Seva Das",
    "email": "seva.das@example.com",
    "mobileNumber": "9876543211",
    "address": {
      "houseNumber": "45",
      "street": "Gaur Nagar",
      "area": "Mayapur",
      "city": "Nadia",
      "state": "West Bengal",
      "pinCode": "741313",
      "country": "India"
    },
    "password": "Password1",
    "confirmPassword": "Password1",
    "centre": {
      "mode": "join",
      "code": "ABC234"
    }
  }'
```

### 5. Login
```bash
curl -i -X POST "$BASE_URL/auth/login" \
  -H "Content-Type: application/json" \
  -d '{
    "email": "ram.das@example.com",
    "password": "Password1"
  }'
```

### 6. Refresh tokens
```bash
curl -i -X POST "$BASE_URL/auth/refresh" \
  -H "Content-Type: application/json" \
  -d '{
    "refreshToken": "<REFRESH_TOKEN>"
  }'
```

### 7. Get current user (`GET /auth/me`)
```bash
curl -i "$BASE_URL/auth/me" \
  -H "Authorization: Bearer <ACCESS_TOKEN>"
```

### 8. Update profile (`PUT /auth/profile`)
```bash
curl -i -X PUT "$BASE_URL/auth/profile" \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{
    "fullName": "Ram Chandra Das",
    "mobileNumber": "09876543212",
    "address": {
      "houseNumber": "14A",
      "street": "Parikrama Marg",
      "area": "Raman Reti",
      "city": "Vrindavan",
      "state": "Uttar Pradesh",
      "pinCode": "281121",
      "country": "India"
    }
  }'
```

### 9. Get Firebase custom token (`POST /auth/firebase-token`, optional)
```bash
curl -i -X POST "$BASE_URL/auth/firebase-token" \
  -H "Authorization: Bearer <ACCESS_TOKEN>"
```

### 10. Logout
```bash
curl -i -X POST "$BASE_URL/auth/logout" \
  -H "Authorization: Bearer <ACCESS_TOKEN>" \
  -H "Content-Type: application/json" \
  -d '{}'
```

### 11. Forgot password — send OTP
```bash
curl -i -X POST "$BASE_URL/auth/forgot-password/send-otp" \
  -H "Content-Type: application/json" \
  -d '{
    "email": "ram.das@example.com"
  }'
```

### 12. Forgot password — reset password
```bash
curl -i -X POST "$BASE_URL/auth/forgot-password/reset" \
  -H "Content-Type: application/json" \
  -d '{
    "email": "ram.das@example.com",
    "otp": "123456",
    "newPassword": "NewPassword2",
    "confirmPassword": "NewPassword2"
  }'
```
