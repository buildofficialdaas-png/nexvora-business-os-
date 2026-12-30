# Nexvora — Trusted Web Activity (TWA) Windows Packaging Guide

This guide provides the complete, Windows-tested workflow to package Nexvora into a signed Android App Bundle (`.aab`) for Google Play Store publication using Google's official Bubblewrap CLI tool.

---

## 1. Canonical Application Identification

* **Application Name**: Nexvora — Business Operating System
* **Launcher Name**: Nexvora
* **Recommended Package ID**: `in.nexvora.app`
  * *Rationale*: Reverse domain notation for Indian commercial enterprise (`.in`), brand identifier (`nexvora`), application classification (`.app`). Confirmed unique and non-conflicting.
* **Theme & Splash Color**: `#090d16`
* **PWA Icons**:
  * 192x192 Standard: `/pwa-192x192.png`
  * 512x512 Standard: `/pwa-512x512.png`
  * 512x512 Maskable (with 15% safe-zone margin): `/pwa-maskable-512x512.png`
* **Verified Public URLs**:
  * Privacy Policy: `https://<YOUR_PRODUCTION_DOMAIN>/privacy`
  * Account & Data Deletion Portal: `https://<YOUR_PRODUCTION_DOMAIN>/delete-account`

---

## 2. Windows Prerequisites (PowerShell)

### A. Node.js (v18+ or v20+ LTS)
Verify in PowerShell:
```powershell
node --version
npm --version
```

### B. Java Development Kit (JDK 17)
Bubblewrap requires JDK 17 (recommended: Eclipse Temurin or Microsoft OpenJDK 17).
Install via Windows Package Manager (`winget`):
```powershell
winget install EclipseAdoptium.Temurin.17.JDK
```

Set your `JAVA_HOME` environment variable (run PowerShell as Administrator or via System Properties):
```powershell
[System.Environment]::SetEnvironmentVariable('JAVA_HOME', 'C:\Program Files\Eclipse Adoptium\jdk-17.0.14.7-hotspot', 'User')
```
*Verify*: Close and re-open PowerShell, then execute:
```powershell
javac -version
```

### C. Android SDK Command-Line Tools
If you have Android Studio installed, Android SDK is typically located at:
`C:\Users\<YourUsername>\AppData\Local\Android\Sdk`

Set `ANDROID_HOME`:
```powershell
[System.Environment]::SetEnvironmentVariable('ANDROID_HOME', "$env:LOCALAPPDATA\Android\Sdk", 'User')
```
Ensure `%ANDROID_HOME%\cmdline-tools\latest\bin` and `%ANDROID_HOME%\platform-tools` are added to your `Path`.

*Note*: If you do not have Android SDK pre-installed, Bubblewrap can automatically download and manage its own Android SDK during the initial setup!

### D. Bubblewrap CLI
Install the official Google Bubblewrap CLI globally:
```powershell
npm install -g @bubblewrap/cli
```

Verify your Windows environment with the Bubblewrap health check:
```powershell
bubblewrap doctor
```
*(All checks should report green or offer automatic remediation).*

---

## 3. Generate Android Release Signing Keystore (Windows)

Do **NOT** share or commit signing keys to version control. Generate your private production keystore locally:

### PowerShell Single-Line Command:
```powershell
keytool -genkeypair -v -keystore nexvora-release-key.keystore -alias nexvora -keyalg RSA -keysize 2048 -validity 10000
```

### PowerShell Multiline Equivalent (using backticks):
```powershell
keytool -genkeypair -v `
  -keystore nexvora-release-key.keystore `
  -alias nexvora `
  -keyalg RSA `
  -keysize 2048 `
  -validity 10000
```

**Prompts During Generation**:
1. Enter a strong keystore password and write it down in an encrypted password manager.
2. Enter your Organization Name (`Nexvora`), City, State, and Two-letter Country Code (`IN`).
3. Confirm details with `yes`.

---

## 4. Extract Certificate SHA-256 Fingerprint (Windows)

To link your live website to your Android app via Digital Asset Links, you must extract the SHA-256 fingerprint from your keystore:

```powershell
keytool -list -v -keystore nexvora-release-key.keystore -alias nexvora
```

Look for the line:
```text
Certificate fingerprints:
     SHA256: 14:6D:E8:F2:... (64 hex characters separated by colons)
```
Copy this fingerprint (e.g. `14:6D:E8:F2:...`).

---

## 5. Configure Digital Asset Links (`assetlinks.json`)

To remove the Chrome browser navigation bar and run Nexvora as a true full-screen native Android app, Digital Asset Links must be served from your live domain.

1. Open `public/.well-known/assetlinks.template.json`.
2. Save it as `public/.well-known/assetlinks.json`.
3. Replace the placeholder with your actual extracted SHA-256 fingerprint:

```json
[
  {
    "relation": ["delegate_permission/common.handle_all_urls"],
    "target": {
      "namespace": "android_app",
      "package_name": "in.nexvora.app",
      "sha256_cert_fingerprints": [
        "PASTE_YOUR_ACTUAL_SHA256_FINGERPRINT_HERE"
      ]
    }
  }
]
```

Deploy the website to your live domain so that it is publicly accessible over HTTPS at:
`https://<YOUR_PRODUCTION_DOMAIN>/.well-known/assetlinks.json`

*(Nexvora's server is already configured to serve this file with `Content-Type: application/json` and `Cache-Control: public, max-age=3600`).*

### Verify Digital Asset Links:
Test using Google's official Asset Links API in your browser or via curl:
```text
https://digitalassetlinks.googleapis.com/v1/statements:check?source.web.site=https://<YOUR_PRODUCTION_DOMAIN>&relation=delegate_permission/common.handle_all_urls&target.android_app.package_name=in.nexvora.app
```
*(Must return `"linked": true`).*

---

## 6. Build the Signed Android App Bundle (.aab) with Bubblewrap

Once your production domain is live with `manifest.webmanifest` and `assetlinks.json`:

### Step A: Initialize the TWA project
```powershell
bubblewrap init --manifest=https://<YOUR_PRODUCTION_DOMAIN>/manifest.webmanifest
```
Bubblewrap will read the manifest and ask for configuration confirmation:
* **Package name**: `in.nexvora.app`
* **App name**: `Nexvora — Business Operating System`
* **Short name / Launcher name**: `Nexvora`
* **Display mode**: `standalone`
* **Orientation**: `portrait-primary`
* **Signing key path**: `.\nexvora-release-key.keystore`
* **Key alias**: `nexvora`

### Step B: Build the signed Android App Bundle
```powershell
bubblewrap build
```
When prompted, enter your keystore password.

Bubblewrap will compile the native Android wrapper and output:
* `app-release-signed.aab` (Ready for upload to Google Play Console)

---

## 7. Google Play Console Submission Checklist

1. **Google Play Console Account**:
   - Register at [play.google.com/console](https://play.google.com/console) (one-time $25 USD registration fee).
   - Complete developer identity verification.

2. **Create New App**:
   - **App name**: Nexvora — Business Operating System
   - **Default language**: English (India) / English (United States)
   - **App or game**: App
   - **Free or paid**: Free (in-app subscription / enterprise licensing model)

3. **Store Listing URLs**:
   - **Privacy Policy URL**: `https://<YOUR_PRODUCTION_DOMAIN>/privacy`
   - **Account Deletion URL**: `https://<YOUR_PRODUCTION_DOMAIN>/delete-account`
   - **Developer Contact Email**: `build.official.yuktara@gmail.com`

4. **Data Safety Form Declarations**:
   - **Personal info**: Email address, phone number (used strictly for account management, authentication, and security alerts).
   - **Financial info**: Purchase orders, invoices, tax identifiers (business ERP records; consumer banking info is not collected).
   - **App activity**: Audit logs, security access trails (fraud prevention and tenant security).
   - **Data sharing**: No data shared with third parties for marketing or tracking.
   - **Security practices**: Encrypted in transit (TLS 1.3), independent account deletion supported.

5. **Graphics & Assets**:
   - **App Icon**: 512x512 PNG (`public/pwa-512x512.png`).
   - **Feature Graphic**: 1024x500 JPG or PNG (designed with Nexvora logo and star mark).
   - **Phone Screenshots**: Minimum 4 screenshots captured from the live application (Executive Command Center, Invoice & Ledger, Team & RBAC, Autopilot Agent).

6. **Release**:
   - Navigate to **Production** > **Create new release**.
   - Upload `app-release-signed.aab`.
   - Add release notes: `Initial release of Nexvora — Business Operating System V1.0.0`.
   - Review and submit for Google Play compliance review.
