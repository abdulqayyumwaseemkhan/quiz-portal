// 100% Browser-Safe Mongoose & MongoDB Collection Engine for Node.js + Express & MERN Stack Labs.
// Persists collections per workspace in localStorage so data survives edits/reloads until Reset.

function generateObjectId() {
  const ts = Math.floor(Date.now() / 1000)
    .toString(16)
    .padStart(8, '0');
  let rand = '';
  for (let i = 0; i < 16; i++) {
    rand += Math.floor(Math.random() * 16).toString(16);
  }
  return (ts + rand).slice(0, 24);
}

function pluralizeCollectionName(modelName = '') {
  const lower = String(modelName).trim().toLowerCase();
  if (!lower) return 'items';
  if (lower.endsWith('s')) return lower;
  if (lower === 'person') return 'people';
  if (lower.endsWith('y') && !/[aeiou]y$/.test(lower)) {
    return lower.slice(0, -1) + 'ies';
  }
  return lower + 's';
}

function deepClone(val) {
  if (val === undefined) return undefined;
  return JSON.parse(JSON.stringify(val));
}

function getByPath(obj, pathStr) {
  if (!obj || !pathStr) return undefined;
  const parts = String(pathStr).split('.');
  let cur = obj;
  for (const p of parts) {
    if (cur == null) return undefined;
    cur = cur[p];
  }
  return cur;
}

function matchesCondition(actualVal, cond) {
  if (cond !== null && typeof cond === 'object' && !(cond instanceof RegExp) && !Array.isArray(cond)) {
    for (const [op, target] of Object.entries(cond)) {
      if (op === '$eq' && actualVal !== target) return false;
      if (op === '$ne' && actualVal === target) return false;
      if (op === '$gt' && !(actualVal > target)) return false;
      if (op === '$gte' && !(actualVal >= target)) return false;
      if (op === '$lt' && !(actualVal < target)) return false;
      if (op === '$lte' && !(actualVal <= target)) return false;
      if (op === '$in' && (!Array.isArray(target) || !target.includes(actualVal))) return false;
      if (op === '$nin' && Array.isArray(target) && target.includes(actualVal)) return false;
      if (op === '$exists') {
        const exists = actualVal !== undefined;
        if (Boolean(target) !== exists) return false;
      }
      if (op === '$regex') {
        const flags = cond.$options || '';
        const rx = target instanceof RegExp ? target : new RegExp(String(target), flags);
        if (!rx.test(String(actualVal ?? ''))) return false;
      }
    }
    return true;
  }

  if (cond instanceof RegExp) {
    return cond.test(String(actualVal ?? ''));
  }

  if (Array.isArray(actualVal) && !Array.isArray(cond)) {
    return actualVal.includes(cond);
  }

  return String(actualVal ?? '') === String(cond ?? '') && (actualVal === cond || (actualVal && cond && String(actualVal) === String(cond)));
}

function matchesFilter(doc, filter = {}) {
  if (!filter || typeof filter !== 'object') return true;
  for (const [key, cond] of Object.entries(filter)) {
    if (key === '$or' && Array.isArray(cond)) {
      if (!cond.some((sub) => matchesFilter(doc, sub))) return false;
      continue;
    }
    if (key === '$and' && Array.isArray(cond)) {
      if (!cond.every((sub) => matchesFilter(doc, sub))) return false;
      continue;
    }
    const actualVal = getByPath(doc, key);
    if (!matchesCondition(actualVal, cond)) return false;
  }
  return true;
}

function applyProjection(doc, selectSpec) {
  if (!selectSpec) return deepClone(doc);
  const copy = deepClone(doc);
  const fields =
    typeof selectSpec === 'string'
      ? selectSpec
          .trim()
          .split(/\s+/)
          .filter(Boolean)
      : Object.entries(selectSpec).map(([k, v]) => (v ? k : `-${k}`));

  const exclusions = fields.filter((f) => f.startsWith('-')).map((f) => f.slice(1));
  const inclusions = fields.filter((f) => !f.startsWith('-')).map((f) => f.replace(/^\+/, ''));

  if (inclusions.length > 0) {
    const picked = { _id: copy._id };
    inclusions.forEach((f) => {
      if (Object.prototype.hasOwnProperty.call(copy, f)) picked[f] = copy[f];
    });
    if (exclusions.includes('_id')) delete picked._id;
    return picked;
  }

  exclusions.forEach((f) => {
    delete copy[f];
  });
  return copy;
}

function applyUpdateOperators(targetDoc, update = {}) {
  const next = deepClone(targetDoc);
  const keys = Object.keys(update || {});
  const hasDollarOp = keys.some((k) => k.startsWith('$'));

  if (!hasDollarOp) {
    Object.entries(update || {}).forEach(([k, v]) => {
      if (k !== '_id') next[k] = deepClone(v);
    });
    return next;
  }

  if (update.$set && typeof update.$set === 'object') {
    Object.entries(update.$set).forEach(([k, v]) => {
      if (k !== '_id') next[k] = deepClone(v);
    });
  }
  if (update.$unset && typeof update.$unset === 'object') {
    Object.keys(update.$unset).forEach((k) => {
      if (k !== '_id') delete next[k];
    });
  }
  if (update.$inc && typeof update.$inc === 'object') {
    Object.entries(update.$inc).forEach(([k, delta]) => {
      next[k] = (Number(next[k]) || 0) + Number(delta || 0);
    });
  }
  if (update.$push && typeof update.$push === 'object') {
    Object.entries(update.$push).forEach(([k, item]) => {
      if (!Array.isArray(next[k])) next[k] = [];
      next[k].push(deepClone(item));
    });
  }
  if (update.$addToSet && typeof update.$addToSet === 'object') {
    Object.entries(update.$addToSet).forEach(([k, item]) => {
      if (!Array.isArray(next[k])) next[k] = [];
      if (!next[k].some((x) => JSON.stringify(x) === JSON.stringify(item))) {
        next[k].push(deepClone(item));
      }
    });
  }
  if (update.$pull && typeof update.$pull === 'object') {
    Object.entries(update.$pull).forEach(([k, cond]) => {
      if (Array.isArray(next[k])) {
        next[k] = next[k].filter((item) => !matchesCondition(item, cond));
      }
    });
  }

  return next;
}

class MongooseQuery {
  constructor(executor) {
    this._executor = executor;
    this._sort = null;
    this._limit = null;
    this._skip = 0;
    this._select = null;
    this._isSingle = false;
  }

  sort(spec) {
    this._sort = spec;
    return this;
  }

  limit(n) {
    this._limit = Number(n);
    return this;
  }

  skip(n) {
    this._skip = Number(n) || 0;
    return this;
  }

  select(spec) {
    this._select = spec;
    return this;
  }

  lean() {
    return this;
  }

  populate() {
    return this;
  }

  async exec() {
    let result = await this._executor();
    if (Array.isArray(result)) {
      if (this._sort) {
        const sortEntries =
          typeof this._sort === 'string'
            ? this._sort
                .trim()
                .split(/\s+/)
                .map((tok) => (tok.startsWith('-') ? [tok.slice(1), -1] : [tok.replace(/^\+/, ''), 1]))
            : Object.entries(this._sort).map(([k, dir]) => [k, dir === -1 || dir === 'desc' ? -1 : 1]);

        result = result.slice().sort((a, b) => {
          for (const [field, dir] of sortEntries) {
            const va = a?.[field];
            const vb = b?.[field];
            if (va === vb) continue;
            return (va > vb ? 1 : -1) * dir;
          }
          return 0;
        });
      }
      if (this._skip > 0) {
        result = result.slice(this._skip);
      }
      if (this._limit !== null && !Number.isNaN(this._limit)) {
        result = result.slice(0, Math.max(0, this._limit));
      }
      if (this._select) {
        result = result.map((doc) => applyProjection(doc, this._select));
      }
      return result;
    }

    if (result && typeof result === 'object' && this._select) {
      return applyProjection(result, this._select);
    }
    return result;
  }

  then(onFulfilled, onRejected) {
    return this.exec().then(onFulfilled, onRejected);
  }

  catch(onRejected) {
    return this.exec().catch(onRejected);
  }

  finally(onFinally) {
    return this.exec().finally(onFinally);
  }
}

export function createMongooseInstance({ dbKey = 'default', onLog = () => {}, onMutate = () => {} } = {}) {
  const storageKey = `ide_mongodb_v1_${dbKey}`;
  let memoryStore = {};

  function readStore() {
    try {
      const raw = localStorage.getItem(storageKey);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') {
          memoryStore = parsed;
          return memoryStore;
        }
      }
    } catch {
      // fallback to memoryStore
    }
    return memoryStore;
  }

  function writeStore(nextStore) {
    memoryStore = nextStore;
    try {
      localStorage.setItem(storageKey, JSON.stringify(nextStore));
    } catch {
      // ignore quota issues
    }
    onMutate(deepClone(nextStore));
  }

  readStore();

  function getCollectionDocs(collectionName) {
    const store = readStore();
    if (!Array.isArray(store[collectionName])) {
      store[collectionName] = [];
    }
    return store[collectionName];
  }

  function saveCollectionDocs(collectionName, docs) {
    const store = readStore();
    store[collectionName] = docs;
    writeStore(store);
  }

  class Schema {
    constructor(definition = {}, options = {}) {
      this.definition = definition;
      this.options = options;
      this.methods = {};
      this.statics = {};
      this._preSaveHooks = [];
    }

    pre(hookName, fn) {
      if (hookName === 'save' && typeof fn === 'function') {
        this._preSaveHooks.push(fn);
      }
      return this;
    }

    index() {
      return this;
    }

    virtual() {
      return { get: () => {}, set: () => {} };
    }
  }

  Schema.Types = {
    ObjectId: String,
    Mixed: Object,
    String,
    Number,
    Boolean,
    Date,
    Array,
  };

  function coerceAndValidate(rawInput = {}, schema, isPartial = false) {
    const doc = deepClone(rawInput || {});
    if (!schema || !schema.definition) return doc;

    for (const [field, rule] of Object.entries(schema.definition)) {
      const isObjRule =
        rule !== null && typeof rule === 'object' && !Array.isArray(rule) && typeof rule !== 'function';
      const fieldType = isObjRule ? rule.type : rule;
      let val = doc[field];

      if (val === undefined && !isPartial && isObjRule && rule.default !== undefined) {
        val = typeof rule.default === 'function' ? rule.default() : deepClone(rule.default);
      }

      if (val === undefined && !isPartial && Array.isArray(fieldType)) {
        val = [];
      }

      if (typeof val === 'string' && isObjRule) {
        if (rule.trim) val = val.trim();
        if (rule.lowercase) val = val.toLowerCase();
        if (rule.uppercase) val = val.toUpperCase();
      }

      if (val !== undefined && val !== null) {
        if (fieldType === Number) val = Number(val);
        else if (fieldType === Boolean) val = Boolean(val);
        else if (fieldType === String) val = String(val);
      }

      if (!isPartial && isObjRule && rule.required) {
        const reqMsg = Array.isArray(rule.required)
          ? rule.required[1]
          : `Path \`${field}\` is required.`;
        if (val === undefined || val === null || val === '') {
          const err = new Error(`ValidationError: ${reqMsg}`);
          err.name = 'ValidationError';
          throw err;
        }
      }

      if (val !== undefined && isObjRule && Array.isArray(rule.enum) && !rule.enum.includes(val)) {
        const err = new Error(
          `ValidationError: \`${val}\` is not a valid enum value for path \`${field}\`.`
        );
        err.name = 'ValidationError';
        throw err;
      }

      if (val !== undefined) {
        doc[field] = val;
      }
    }

    return doc;
  }

  const models = {};

  function wrapDocumentInstance(rawData, ModelCtor, schema, collectionName) {
    const instance = Object.assign({}, deepClone(rawData));

    if (schema?.methods) {
      Object.entries(schema.methods).forEach(([name, fn]) => {
        Object.defineProperty(instance, name, {
          value: fn.bind(instance),
          enumerable: false,
        });
      });
    }

    Object.defineProperty(instance, 'toObject', {
      value: () => deepClone(instance),
      enumerable: false,
    });

    Object.defineProperty(instance, 'toJSON', {
      value: () => deepClone(instance),
      enumerable: false,
    });

    Object.defineProperty(instance, 'save', {
      value: async function () {
        if (schema?._preSaveHooks?.length) {
          for (const hook of schema._preSaveHooks) {
            await new Promise((resolve, reject) => {
              try {
                if (hook.length >= 1) {
                  hook.call(instance, (err) => (err ? reject(err) : resolve()));
                } else {
                  Promise.resolve(hook.call(instance)).then(resolve, reject);
                }
              } catch (e) {
                reject(e);
              }
            });
          }
        }

        const validated = coerceAndValidate(instance, schema, false);
        const nowIso = new Date().toISOString();
        if (!validated._id) validated._id = generateObjectId();
        if (schema?.options?.timestamps) {
          if (!validated.createdAt) validated.createdAt = nowIso;
          validated.updatedAt = nowIso;
        }

        const docs = getCollectionDocs(collectionName).slice();
        const existingIdx = docs.findIndex((d) => String(d._id) === String(validated._id));
        if (existingIdx >= 0) {
          docs[existingIdx] = validated;
        } else {
          docs.push(validated);
        }
        saveCollectionDocs(collectionName, docs);

        Object.keys(instance).forEach((k) => delete instance[k]);
        Object.assign(instance, deepClone(validated));
        return instance;
      },
      enumerable: false,
    });

    Object.defineProperty(instance, 'deleteOne', {
      value: async function () {
        const docs = getCollectionDocs(collectionName);
        const filtered = docs.filter((d) => String(d._id) !== String(instance._id));
        saveCollectionDocs(collectionName, filtered);
        return { acknowledged: true, deletedCount: docs.length - filtered.length };
      },
      enumerable: false,
    });

    return instance;
  }

  function createModel(modelName, schema) {
    if (models[modelName]) return models[modelName];
    const collectionName =
      schema?.options?.collection || pluralizeCollectionName(modelName);

    // Ensure collection key is registered in store so Compass viewer shows defined models immediately
    const currentStore = readStore();
    if (!Array.isArray(currentStore[collectionName])) {
      currentStore[collectionName] = [];
      writeStore(currentStore);
    }

    function Model(initData = {}) {
      if (!(this instanceof Model)) {
        return new Model(initData);
      }
      const prepared = coerceAndValidate(initData, schema, true);
      if (!prepared._id) prepared._id = generateObjectId();
      return wrapDocumentInstance(prepared, Model, schema, collectionName);
    }

    Model.modelName = modelName;
    Model.collection = { collectionName, name: collectionName };

    Model.find = function (filter = {}, projection = null) {
      const q = new MongooseQuery(async () => {
        const docs = getCollectionDocs(collectionName);
        return docs
          .filter((d) => matchesFilter(d, filter))
          .map((d) => wrapDocumentInstance(d, Model, schema, collectionName));
      });
      if (projection) q.select(projection);
      return q;
    };

    Model.findOne = function (filter = {}, projection = null) {
      const q = new MongooseQuery(async () => {
        const docs = getCollectionDocs(collectionName);
        const found = docs.find((d) => matchesFilter(d, filter));
        return found ? wrapDocumentInstance(found, Model, schema, collectionName) : null;
      });
      if (projection) q.select(projection);
      return q;
    };

    Model.findById = function (id, projection = null) {
      return Model.findOne({ _id: String(id) }, projection);
    };

    Model.create = async function (payload) {
      if (Array.isArray(payload)) {
        const created = [];
        for (const item of payload) {
          const inst = new Model(item);
          await inst.save();
          created.push(inst);
        }
        return created;
      }
      const inst = new Model(payload);
      await inst.save();
      return inst;
    };

    Model.insertMany = async function (arr = []) {
      return Model.create(Array.isArray(arr) ? arr : [arr]);
    };

    Model.findOneAndUpdate = function (filter = {}, update = {}, options = {}) {
      return new MongooseQuery(async () => {
        const docs = getCollectionDocs(collectionName).slice();
        const idx = docs.findIndex((d) => matchesFilter(d, filter));
        if (idx === -1) {
          if (options.upsert) {
            const base = applyUpdateOperators({}, update);
            const created = await Model.create(base);
            return created;
          }
          return null;
        }
        const before = deepClone(docs[idx]);
        let updated = applyUpdateOperators(before, update);
        if (options.runValidators) {
          updated = coerceAndValidate(updated, schema, false);
        }
        if (schema?.options?.timestamps) {
          updated.updatedAt = new Date().toISOString();
        }
        docs[idx] = updated;
        saveCollectionDocs(collectionName, docs);
        const returnNew = options.new === true || options.returnDocument === 'after';
        return wrapDocumentInstance(returnNew ? updated : before, Model, schema, collectionName);
      });
    };

    Model.findByIdAndUpdate = function (id, update = {}, options = {}) {
      return Model.findOneAndUpdate({ _id: String(id) }, update, options);
    };

    Model.updateOne = async function (filter = {}, update = {}) {
      const docs = getCollectionDocs(collectionName).slice();
      const idx = docs.findIndex((d) => matchesFilter(d, filter));
      if (idx === -1) return { acknowledged: true, matchedCount: 0, modifiedCount: 0 };
      const updated = applyUpdateOperators(docs[idx], update);
      if (schema?.options?.timestamps) updated.updatedAt = new Date().toISOString();
      docs[idx] = updated;
      saveCollectionDocs(collectionName, docs);
      return { acknowledged: true, matchedCount: 1, modifiedCount: 1 };
    };

    Model.updateMany = async function (filter = {}, update = {}) {
      const docs = getCollectionDocs(collectionName).slice();
      let count = 0;
      const next = docs.map((d) => {
        if (!matchesFilter(d, filter)) return d;
        count++;
        const u = applyUpdateOperators(d, update);
        if (schema?.options?.timestamps) u.updatedAt = new Date().toISOString();
        return u;
      });
      if (count > 0) saveCollectionDocs(collectionName, next);
      return { acknowledged: true, matchedCount: count, modifiedCount: count };
    };

    Model.findOneAndDelete = function (filter = {}) {
      return new MongooseQuery(async () => {
        const docs = getCollectionDocs(collectionName).slice();
        const idx = docs.findIndex((d) => matchesFilter(d, filter));
        if (idx === -1) return null;
        const [removed] = docs.splice(idx, 1);
        saveCollectionDocs(collectionName, docs);
        return wrapDocumentInstance(removed, Model, schema, collectionName);
      });
    };

    Model.findByIdAndDelete = function (id) {
      return Model.findOneAndDelete({ _id: String(id) });
    };

    Model.deleteOne = async function (filter = {}) {
      const docs = getCollectionDocs(collectionName).slice();
      const idx = docs.findIndex((d) => matchesFilter(d, filter));
      if (idx === -1) return { acknowledged: true, deletedCount: 0 };
      docs.splice(idx, 1);
      saveCollectionDocs(collectionName, docs);
      return { acknowledged: true, deletedCount: 1 };
    };

    Model.deleteMany = async function (filter = {}) {
      const docs = getCollectionDocs(collectionName);
      const remaining = docs.filter((d) => !matchesFilter(d, filter));
      const deletedCount = docs.length - remaining.length;
      saveCollectionDocs(collectionName, remaining);
      return { acknowledged: true, deletedCount };
    };

    Model.countDocuments = function (filter = {}) {
      return new MongooseQuery(async () => {
        const docs = getCollectionDocs(collectionName);
        return docs.filter((d) => matchesFilter(d, filter)).length;
      });
    };

    Model.estimatedDocumentCount = function () {
      return Model.countDocuments({});
    };

    if (schema?.statics) {
      Object.entries(schema.statics).forEach(([name, fn]) => {
        Model[name] = fn.bind(Model);
      });
    }

    models[modelName] = Model;
    return Model;
  }

  const connection = {
    readyState: 1,
    name: 'mern_lab_db',
    host: '127.0.0.1',
    on: (ev, cb) => {
      if (ev === 'connected' && typeof cb === 'function') setTimeout(cb, 0);
      return connection;
    },
    once: (ev, cb) => {
      if (ev === 'open' && typeof cb === 'function') setTimeout(cb, 0);
      return connection;
    },
    close: async () => {},
  };

  const mongooseShim = {
    Schema,
    Types: {
      ObjectId: Object.assign(
        function ObjectId(v) {
          return v ? String(v) : generateObjectId();
        },
        {
          isValid: (v) => typeof v === 'string' && /^[a-f0-9]{24}$/i.test(v),
        }
      ),
    },
    models,
    connection,
    set: () => mongooseShim,
    connect: async (uri = 'mongodb://127.0.0.1:27017/mern_lab') => {
      const dbPart = String(uri).split('/').pop()?.split('?')[0] || 'mern_lab';
      connection.name = dbPart;
      onLog('info', `MongoDB Connected (${dbPart})`);
      return mongooseShim;
    },
    disconnect: async () => {},
    model: (name, schema) => {
      if (!schema && models[name]) return models[name];
      return createModel(name, schema || new Schema({}, { strict: false }));
    },
  };

  const inspector = {
    getSnapshot: () => deepClone(readStore()),
    insertDocument: (collectionName, rawDoc) => {
      const col = String(collectionName || 'items').trim();
      const docs = getCollectionDocs(col).slice();
      const nowIso = new Date().toISOString();
      const prepared = {
        _id: rawDoc?._id || generateObjectId(),
        ...deepClone(rawDoc || {}),
        createdAt: rawDoc?.createdAt || nowIso,
        updatedAt: nowIso,
      };
      docs.push(prepared);
      saveCollectionDocs(col, docs);
      return prepared;
    },
    deleteDocument: (collectionName, id) => {
      const docs = getCollectionDocs(collectionName);
      const next = docs.filter((d) => String(d._id) !== String(id));
      saveCollectionDocs(collectionName, next);
    },
    clearCollection: (collectionName) => {
      saveCollectionDocs(collectionName, []);
    },
    resetDatabase: () => {
      const store = readStore();
      const cleared = {};
      Object.keys(store).forEach((k) => {
        cleared[k] = [];
      });
      writeStore(cleared);
    },
  };

  return { mongooseShim, inspector };
}
