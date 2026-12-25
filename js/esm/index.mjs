/* نقطه ورود ES Modules برای Capital Manager (قابل استفاده در Node 18+ و باندلرهای مدرن) */
export { SCHEMA_VERSION, IN_TYPES, OUT_TYPES, ALL_TX_TYPES, idOk, validIso } from './schema.mjs';
export { DB_NAME, DB_VERSION, STORE_NAME, createIDBPrimary, IDBPrimary } from './idb-primary.mjs';
export { createVault } from './vault.mjs';
