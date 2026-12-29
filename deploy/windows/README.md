# Server backup (Windows)

1. Copy the three `.ps1` files into one folder on the server.
2. Open PowerShell as administrator, go to that folder, then:
   `powershell -ExecutionPolicy Bypass -File .\setup-backup.ps1`
3. Run a backup now: `Start-ScheduledTask 'Service Portal backup'`
4. Check: `Get-Content C:\ServicePortal\backups\LAST-BACKUP.txt`
5. Test a restore: `powershell -ExecutionPolicy Bypass -File .\restore-test.ps1`

The backup needs the portal database (`jackys_service_portal`); before the portal is deployed it reports FAILED.

Backups stay on this server unless `-CopyTo` points elsewhere. Copy `C:\ServicePortal\backups` off the server regularly.
The portal's settings file (`.env`) is not included: keep a copy in a password manager.
