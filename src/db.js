const DB_NAME = 'mealplanner-local';
const DB_VERSION = 1;

export const COLLECTIONS = Object.freeze({
  dinners: 'dinners',
  recipes: 'recipes',
  groceryItems: 'groceryItems',
  tasks: 'tasks',
});

const collectionNames = new Set(Object.values(COLLECTIONS));
let databasePromise;

function openDatabase() {
  if (!('indexedDB' in window)) {
    return Promise.reject(new Error('This browser does not support local meal storage. Try a recent version of Chrome, Safari, Firefox, or Edge.'));
  }

  if (!databasePromise) {
    databasePromise = new Promise((resolve, reject) => {
      const request = window.indexedDB.open(DB_NAME, DB_VERSION);

      request.onupgradeneeded = () => {
        const database = request.result;
        for (const name of collectionNames) {
          if (!database.objectStoreNames.contains(name)) {
            const store = database.createObjectStore(name, { keyPath: 'id' });
            if (name !== COLLECTIONS.dinners) store.createIndex('byDinnerId', 'dinnerId', { unique: false });
            if (name === COLLECTIONS.dinners) store.createIndex('byUpdatedAt', 'updatedAt', { unique: false });
          }
        }
      };

      request.onsuccess = () => {
        const database = request.result;
        database.onversionchange = () => {
          database.close();
          databasePromise = undefined;
        };
        resolve(database);
      };

      request.onerror = () => {
        databasePromise = undefined;
        reject(request.error ?? new Error('Could not open local meal storage.'));
      };

      request.onblocked = () => {
        reject(new Error('Local meal storage is busy in another tab. Close older MealPlanner tabs and try again.'));
      };
    });
  }

  return databasePromise;
}

function assertCollection(collection) {
  if (!collectionNames.has(collection)) throw new TypeError(`Unknown MealPlanner collection: ${collection}`);
}

async function run(collection, mode, operation) {
  assertCollection(collection);
  const database = await openDatabase();

  return new Promise((resolve, reject) => {
    const transaction = database.transaction(collection, mode);
    const store = transaction.objectStore(collection);
    let result;

    transaction.oncomplete = () => resolve(result);
    transaction.onerror = () => reject(transaction.error ?? new Error('Could not save local meal data.'));
    transaction.onabort = () => reject(transaction.error ?? new Error('The local data change was cancelled.'));

    try {
      const request = operation(store);
      request.onsuccess = () => { result = request.result; };
      request.onerror = () => reject(request.error ?? new Error('Could not read local meal data.'));
    } catch (error) {
      transaction.abort();
      reject(error);
    }
  });
}

export const localStore = Object.freeze({
  list(collection) {
    return run(collection, 'readonly', store => store.getAll());
  },

  get(collection, id) {
    return run(collection, 'readonly', store => store.get(id));
  },

  listForDinner(collection, dinnerId) {
    assertCollection(collection);
    if (collection === COLLECTIONS.dinners) {
      return run(collection, 'readonly', store => store.getAll()).then(rows => rows.filter(row => row.id === dinnerId));
    }
    return run(collection, 'readonly', store => store.index('byDinnerId').getAll(dinnerId));
  },

  save(collection, record) {
    if (!record || typeof record !== 'object' || !record.id) {
      return Promise.reject(new TypeError('Saved records need a stable id.'));
    }
    return run(collection, 'readwrite', store => store.put(record)).then(() => record);
  },

  remove(collection, id) {
    return run(collection, 'readwrite', store => store.delete(id));
  },
});

