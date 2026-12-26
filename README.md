# Orbit Zero — Space Mission Control

Interactive 3D orbital mission control built with **React + Vite**, **Three.js**, and **satellite.js** (`json2satrec`).

## Features
- **Main Dashboard**: Rotating 3D Earth with real CelesTrak GP JSON orbits (`stations`, `cosmos-2251-debris`, `iridium-33-debris`, `fengyun-1c-debris`), 2D/3D screening alerts, upcoming launches feed, and draggable side-by-side object description + 3D preview cards.
- **Launch Satellite (`SIMULATED`)**: Interactive launch site/altitude/inclination setup with live telemetry, Earth rotation, solid travelled path, and dashed predicted next orbit.
- **Screening Alerts**: 24-hour coarse-to-fine (60 s → 1 s) close-approach screening inside a Web Worker, plus a `Stage a demo threat` (`SIMULATED`) button.
- **Data Tables**: Searchable, sortable, paginated views for Satellites, Debris, and NASA NeoWs Asteroids (next 7 days).
- **Orbital Whale (`FICTIONAL GAME`)**: Lazy-loaded player-controlled 3D whale game with controls, 3 debris types, realistic procedural satellites, particles, volumetric light shafts, and an integrated in-game screening alert system.

---

## Local Development

```powershell
npm install
npm run dev
```

Optional local data refreshes:
```powershell
# Refresh CelesTrak GP JSON (enforces a 2-hour cooldown)
npm run refresh:data

# Copy .env.example to .env and set NASA_API_KEY (never prefix with VITE_)
Copy-Item .env.example .env
npm run refresh:feeds
```

Production build:
```powershell
npm run build
```

---

## AWS Deployment (Stage 7: Private S3 + CloudFront + EventBridge + Lambda)

All infrastructure is defined in [infra/template.yaml](infra/template.yaml) and the scheduled refresher lives in [lambda/refresh-feeds/index.mjs](lambda/refresh-feeds/index.mjs).

### Expected Monthly Cost (Hobby / Portfolio Traffic)
| Resource | Purpose | Est. Cost / Month |
| --- | --- | --- |
| **Amazon S3** (private bucket) | Hosts `dist/` + `/data/*.json` (< 50 MB) | ~$0.01 (Free Tier covers 5 GB) |
| **Amazon CloudFront** (HTTPS + OAC) | CDN + HTTPS in front of private S3 | $0.00 (Free Tier: 1 TB egress) |
| **AWS Lambda** (`nodejs22.x`, `arm64`, 256 MB) | Refreshes JSON feeds every 2 hours (~360 runs/mo) | $0.00 (Free Tier: 1M requests) |
| **EventBridge Scheduler** | Triggers Lambda every 2 hours | $0.00 (Free Tier: 14M invocations) |
| **CloudWatch Logs** (14-day retention) | Lambda execution logs | $0.00 (Free Tier: 5 GB) |
| **CloudFront invalidations** | Invalidates updated `/data/*.json` and `/index.html` | $0.00 (first 1,000 paths/mo free) |

> API keys (`NASA_API_KEY`) are stored **only** in Lambda environment variables (`NoEcho: true` parameter) — never in frontend code or Git.

### Step 1: Sign in to AWS CLI
```powershell
aws login
# (or: aws configure  — enter IAM Access Key, Secret Key, region e.g. us-east-1, output json)
aws sts get-caller-identity
```

### Step 2: Build the Frontend & Deploy the Stack
Choose a globally unique lowercase bucket name for `$BUCKET`, and paste your free key from https://api.nasa.gov/ into `$NASA_KEY`:

```powershell
$STACK  = "orbit-zero"
$BUCKET = "orbit-zero-site-<your-unique-id>"
$REGION = "us-east-1"
$NASA_KEY = "<your-nasa-api-key>"

# Build production bundle
npm run build

# Deploy S3 + CloudFront (OAC) + Lambda + EventBridge Scheduler
aws cloudformation deploy `
  --stack-name $STACK `
  --region $REGION `
  --template-file infra/template.yaml `
  --capabilities CAPABILITY_IAM `
  --parameter-overrides BucketName=$BUCKET NasaApiKey=$NASA_KEY
```

### Step 3: Upload the Refresh Lambda Code
```powershell
Compress-Archive -Path lambda/refresh-feeds/index.mjs, lambda/refresh-feeds/package.json -DestinationPath lambda-refresh.zip -Force

aws lambda update-function-code `
  --region $REGION `
  --function-name "$STACK-refresh-feeds" `
  --zip-file fileb://lambda-refresh.zip

Remove-Item lambda-refresh.zip
```

### Step 4: Upload `dist/` to Private S3
```powershell
# Long cache for hashed JS/CSS, textures, and models
aws s3 sync dist "s3://$BUCKET" --delete `
  --exclude "index.html" `
  --exclude "data/*" `
  --cache-control "public,max-age=31536000,immutable"

# Short 5-min cache for JSON feeds
aws s3 sync dist/data "s3://$BUCKET/data" `
  --content-type "application/json; charset=utf-8" `
  --cache-control "public,max-age=300"

# Always revalidate index.html
aws s3 cp dist/index.html "s3://$BUCKET/index.html" `
  --content-type "text/html; charset=utf-8" `
  --cache-control "no-cache"
```

### Step 5: Get Your Live HTTPS URL & Test Lambda Once
```powershell
aws cloudformation describe-stacks `
  --stack-name $STACK `
  --region $REGION `
  --query "Stacks[0].Outputs" `
  --output table

aws lambda invoke `
  --region $REGION `
  --function-name "$STACK-refresh-feeds" `
  response.json; Get-Content response.json; Remove-Item response.json
```

Wait 2–5 minutes for CloudFront to reach **Deployed**, then open the `WebsiteUrl` printed above. Direct S3 URLs return `403 Access Denied` as expected.

---

## Updating After Code Changes

```powershell
npm run build

# Notice --exclude "data/*" keeps the live Lambda-refreshed JSON intact
aws s3 sync dist "s3://$BUCKET" --delete `
  --exclude "index.html" `
  --exclude "data/*" `
  --cache-control "public,max-age=31536000,immutable"

aws s3 cp dist/index.html "s3://$BUCKET/index.html" `
  --content-type "text/html; charset=utf-8" `
  --cache-control "no-cache"

$DIST_ID = aws cloudformation describe-stacks --stack-name $STACK --region $REGION --query "Stacks[0].Outputs[?OutputKey=='DistributionId'].OutputValue" --output text
aws cloudfront create-invalidation --distribution-id $DIST_ID --paths "/index.html"
```

---

## Deleting All AWS Resources

S3 buckets must be emptied before CloudFormation can delete them:

```powershell
$STACK  = "orbit-zero"
$BUCKET = "orbit-zero-site-<your-unique-id>"
$REGION = "us-east-1"

aws s3 rm "s3://$BUCKET" --recursive
aws cloudformation delete-stack --stack-name $STACK --region $REGION
aws cloudformation wait stack-delete-complete --stack-name $STACK --region $REGION
```

This removes the private S3 bucket, CloudFront distribution, OAC, cache policy, Lambda function, IAM roles, CloudWatch log group, and EventBridge Scheduler rule cleanly.

---

## Notes & Disclaimers
- Close approaches are **screening alerts**, not confirmed collisions.
- Launched satellites, staged demo threats, and Orbital Whale test alerts are explicitly labeled **`SIMULATED`**.
- **Orbital Whale** is a fictional game using illustrative procedural assets.
