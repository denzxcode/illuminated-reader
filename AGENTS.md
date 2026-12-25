# Checks
- Start the app first: `npm run dev -- --port 5199`
- Some checks: `node test/check.mjs "part of a name"`
- All checks: `npm test`. It uses Edge. In the cloud, put `CHROMIUM=/opt/pw-browsers/chromium` in front. Drawing is slow there, so timing checks can fail.

# Careful
- A push to main goes live at once, and no checks run first. Work on a branch and run the checks before merging.
- Page turns already feel smooth on an iPad. Don't make them slower.
