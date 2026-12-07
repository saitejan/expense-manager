/**
 * Central export for all Firebase services
 */

export * from './initialization';
export * from './auth';
export {
    getFirebaseDatabase,
    addExpenseToFirebase,
    updateExpenseInFirebase,
    updateExpensesInFirebase,
    deleteExpenseFromFirebase,
    syncPendingExpensesToFirebase,
    syncRestoredCsvToFirebase,
    exportUserBackup,
    restoreUserBackup,
    subscribeToExpenses,
    deleteAllExpensesFromFirebase,
    migrateExpensesToDefaultCurrency,
    getUserPreferences,
    updateUserPreferences,
    subscribeToUserPreferences,
    migrateExpensesToBaseAmounts,
} from './database';
