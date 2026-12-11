# Mana Prayanam Driver

Separate Expo SDK 58 Driver app alongside the customer app. Matching green/amber palette, logo, rounded cards and fields.

## Run

```sh
cd /Users/apple/Ridego/Mana-Prayanam-react-native/Mana-Prayanam-Driver
nvm use
npm ci
npm start
```

Uses port 8082 so the customer app can stay on 8081. Native identity: com.manaprayanam.driver; URL scheme: manaprayanamdriver. No native folders or customer credentials were copied.

## Current scope

Working UI preview: welcome → personal details → vehicle details → review → approval-screen preview. Form validation is local; entries are held in memory only. No account is created and no application is submitted. The approval preview cannot unlock rides.

## Next integration

Phone verification and driver-only sessions, persistent registration drafts, secure document uploads, submission endpoint, and server-owned pending/changes-required/rejected/approved states. Admin review belongs in a separate admin panel. All online/booking endpoints must enforce approval on the backend.

## Checks

```sh
npm run typecheck
npm run lint
```
