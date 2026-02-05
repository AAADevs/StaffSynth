/**
 * CLI Prompts for cleanup script
 */

export const prompts = {
  confirmCleanup: `
╔════════════════════════════════════════════════════════════╗
║ ⚠️  DATABASE CLEANUP CONFIRMATION                          ║
╠════════════════════════════════════════════════════════════╣
║ This script will permanently DELETE:                       ║
║                                                            ║
║ • Biometric logs older than 60 days                        ║
║ • Duplicate logs (keeping first occurrence)                ║
║ • Orphan attendance sessions (no attendance_days record)   ║
║ • Incomplete sessions older than 24 hours                  ║
║ • Unused test/debug collections                           ║
║                                                            ║
║ Actions cannot be undone without backups.                 ║
║ Ensure you have backups enabled before continuing.        ║
╠════════════════════════════════════════════════════════════╣
║ Do you want to proceed? (yes/no)                           ║
╚════════════════════════════════════════════════════════════╝
`,

  backupConfirm: `
╔════════════════════════════════════════════════════════════╗
║ 💾 BACKUP CONFIRMATION                                     ║
╠════════════════════════════════════════════════════════════╣
║ Backup deleted documents before removal?                   ║
║                                                            ║
║ Enabled: All deleted documents saved to ./backups/cleanup  ║
║ Disabled: No recovery possible                             ║
║                                                            ║
║ Recommendation: Enable for production                      ║
╠════════════════════════════════════════════════════════════╣
║ Enable backups? (yes/no)                                   ║
╚════════════════════════════════════════════════════════════╝
`,

  dryRunConfirm: `
╔════════════════════════════════════════════════════════════╗
║ 🔍 DRY RUN CONFIRMATION                                    ║
╠════════════════════════════════════════════════════════════╣
║ Dry Run: Analyzes but does NOT delete anything             ║
║ Production: Performs actual cleanup                        ║
║                                                            ║
║ Recommendation: Start with dry-run to verify scope        ║
╠════════════════════════════════════════════════════════════╣
║ Run in dry-run mode first? (yes/no)                        ║
╚════════════════════════════════════════════════════════════╝
`,
};
