@AGENTS.md

# School Ride: Driver App

School Ride is a school transport service in South Africa. It has three apps:

| App | Tech | Status | Location |
|---|---|---|---|
| Admin dashboard | Lovable (React + Vite) | Built, but on its own test database (see below) | GitHub `schoolride-pilot-seat`, local `Documents\SchoolRide\schoolride-admin` |
| Parent app | Expo SDK 54 + Supabase | Finished | `C:\Users\landi\schoolride-parent` (GitHub repo is named `schoolride-admin`) |
| **Driver app (this repo)** | Expo SDK 54 + Supabase | In progress | `C:\Users\landi\schoolride-driver`, GitHub `schoolride-driver` |

## Database: read before touching data

- The parent and driver apps share ONE Supabase project: `hbmodcdhqvtxcvertyms`. The client is in `lib/supabase.ts`.
- The admin dashboard currently uses a DIFFERENT Lovable Cloud project with a different table design. Ignore it while building the driver app. Linking it is a pre-launch task.
- **Do not create, alter or drop tables, columns, policies or triggers from this app.** If a screen needs a schema change, stop and explain what SQL is needed. The owner runs it by hand in the Supabase SQL Editor, and it gets saved as a numbered file in `schoolride-parent/supabase/migrations`.
- Tables used by this app:
  - `drivers`: `id` (= auth user id), `full_name`, `email`, `phone`, `photo_url`, `status` (enum), `vehicle_make`, `vehicle_model`, `vehicle_colour`, `vehicle_reg`, `years_experience`, `created_at`
  - `rides`: `id`, `child_id`, `driver_id`, `scheduled_time`, `pickup_address`, `pickup_lat`, `pickup_lng`, `dropoff_address`, `dropoff_lat`, `dropoff_lng`, `status` (enum), `fare_amount`, `actual_pickup_time`, `actual_dropoff_time`, `cancelled_by` (enum), `cancellation_reason`, `created_at`
  - `children` (`parent_id` links to `parents`), and `parents` (has `push_token` and `notification_preferences` for push notifications)
- Every new login is automatically added to `parents` UNLESS its user metadata has `role` set to `driver` or `admin`. Driver accounts must also have a row in `drivers` with the same id.
- Test logins: `driver@test.com` (driver) and `parent@test.com` (parent). Never test the driver app with a parent account.
- Parents cannot cancel rides yet (no policy). Drivers cannot cancel either (migration 006): they send a `ride_support_requests` row and can call School Ride.

## Design (match the parent app)

- Navy `#1f2b45` (tab bar, headers), gold `#c8a24d` (active and accent), grey `#8e8e8e` (inactive and secondary text), cream background `#f3efe6`, white cards.
- Fonts: Poppins (`Poppins_700Bold`, `Poppins_600SemiBold`) for headings, Open Sans (`OpenSans_400Regular`, `OpenSans_500Medium`, `OpenSans_700Bold`) for body text.
- Tab bar: copy the pattern in `schoolride-parent/app/(tabs)/_layout.tsx` (Ionicons, safe-area bottom inset, navy background).
- Always handle the Android bottom navigation bar with `react-native-safe-area-context` (this was a Samsung bug in the parent app).

## Driver app status

- Done (Checkpoints 1 and 2): splash, login, Forgot password (`app/forgot-password.tsx`) and the reset screen the email link opens (`app/reset-password.tsx`), tab bar, Home, Ride Detail, ride actions (start, collect, deliver; drivers cannot cancel, they send a support request), Schedule, Earnings, Account (read-only profile and vehicle, help and contact, sign out).
- Earnings pay rules (migration 007): rates live in the one-row `driver_pay_settings` table (read-only for drivers). The database trigger `rides_fare_on_complete` fills `fare_amount`, `distance_km`, `trip_number_of_day`, `hourly_component` and `km_component` when a ride becomes completed. **Until live GPS exists (Checkpoint 3), `distance_km` is the STRAIGHT-LINE distance between pickup and drop-off, not the road distance.** Replace it with GPS distance in Checkpoint 3.
- Account also has Documents (read-only licence and police clearance, migration 010; amber warning within 30 days, red Home banner once expired), weekly Availability (edit mode, migration 008) and Notification settings (saved to `drivers.notification_preferences` via `set_driver_notification_preferences`, migration 009; sending is Checkpoint 3).
- **Migrations 007 to 010 are written and committed but were NOT applied** (the Supabase database was unreachable when they were written). Apply them in order in the SQL Editor, then run `supabase/seed_driver_test_rides.sql`. The Earnings, Account and Home screens need them.
- Forgot password redirect URLs to allow in Supabase (Authentication > URL Configuration > Redirect URLs): `schoolridedriver://reset-password` (dev build / release) and `exp://**` (Expo Go testing).
- Next: Checkpoint 3 (Navigate, live GPS, push notifications to parents; needs an Expo development build), then the full end-to-end test.
- Database changes are applied through the Supabase MCP from PowerShell (`claude.cmd`) and saved as numbered files in `supabase/migrations`.

## Working rules

- One screen per task. When it works on the phone, commit and push.
- No paid services or plan upgrades. Everything must run on free tiers until launch.
- Keep secrets out of `EXPO_PUBLIC_` variables (they ship inside the app). Payment signing belongs server-side.
