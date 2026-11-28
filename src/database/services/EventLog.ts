import * as BrowserKeyValueStore from "@effect/platform-browser/BrowserKeyValueStore"
import * as BrowserSocket from "@effect/platform-browser/BrowserSocket"
import * as IndexedDb from "@effect/platform-browser/IndexedDb"
import { IndexedDbQueryError } from "@effect/platform-browser/IndexedDbQueryBuilder"
import * as Arr from "effect/Array"
import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as Option from "effect/Option"
import * as Schema from "effect/Schema"
import * as Scope from "effect/Scope"
import * as Stream from "effect/Stream"
import * as SubscriptionRef from "effect/SubscriptionRef"
import type * as Event from "effect/eventlog/Event"
import type * as EventGroup from "effect/eventlog/EventGroup"
import * as EventJournal from "effect/eventlog/EventJournal"
import * as EventLog from "effect/eventlog/EventLog"
import * as EventLogEncryption from "effect/eventlog/EventLogEncryption"
import { StoreId } from "effect/eventlog/EventLogMessage"
import * as EventLogRemote from "effect/eventlog/EventLogRemote"
import * as KeyValueStore from "effect/persistence/KeyValueStore"
import * as Reactivity from "effect/reactivity/Reactivity"
import * as RpcClient from "effect/rpc/RpcClient"
import * as RpcSerialization from "effect/rpc/RpcSerialization"
import { AiChatEvents } from "../../aiChat/services/Events.ts"
import { AiChatLayer } from "../../aiChat/services/Handlers.ts"
import { GroceryEvents } from "../../groceries/services/Events.ts"
import { GroceriesLayer } from "../../groceries/services/Handlers.ts"
import * as LocalSetting from "../../lib/LocalSetting.ts"
import { withWebLock } from "../../lib/WebLock.ts"
import { MealPlanEvents } from "../../mealPlan/services/Events.ts"
import { MealPlanLayer } from "../../mealPlan/services/Handlers.ts"
import { MenuEvents } from "../../menus/services/Events.ts"
import { MenusLayer } from "../../menus/services/Handlers.ts"
import { RecipeEvents } from "../../recipes/services/Events.ts"
import { RecipesLayer } from "../../recipes/services/Handlers.ts"
import { SettingsEvents } from "../../settings/services/Events.ts"
import { SettingsLayer } from "../../settings/services/Handlers.ts"
import { TimerEvents } from "../../timers/services/Events.ts"
import { TimersLayer } from "../../timers/services/Handlers.ts"
import {
  QueryBuilder,
  type TableName,
  layerIndexedDb,
  setDatabaseBlocked,
  tableNames,
} from "./IndexedDb.ts"

// Events
//
// One EventGroup per module, with its handlers provided by `EventLogLayer`.

export const CheffectEvents = EventLog.schema(
  RecipeEvents,
  SettingsEvents,
  TimerEvents,
  MealPlanEvents,
  MenuEvents,
  GroceryEvents,
  AiChatEvents,
)

export type EventPayload =
  (typeof CheffectEvents.groups)[number] extends EventGroup.EventGroup<
    infer _Event
  >
    ? _Event extends Event.Event<
        infer _Tag,
        infer _Payload,
        infer _Success,
        infer _Error
      >
      ? {
          readonly event: _Tag
          readonly payload: _Payload["Type"]
        }
      : never
    : never

// Journal and store
//
// The journal database is named explicitly because its name is also the Web
// Lock prefix, and the durability barrier opens it by name. `CurrentStoreId`
// goes to the sync server in plaintext, so it is a fixed value and never the
// identity. Both are new for rows: the events before them can't be read as
// rows, so that store isn't synced any more. Its data moves over as an export
// from the old build imported into this one.

export const journalDatabaseName = "cheffect_journal"

export const storeId: StoreId = StoreId.make("rows")

// Identity, server URL and Enable Sync
//
// All three use schema-backed settings in localStorage. The identity lives under
// `cheffect:identity`, generated on the first launch before the EventLog
// layer builds. Whoever has it can read and write all data; Settings shows
// it masked, as the "Sync key".

export const identityKey = "cheffect:identity"
export const syncServerUrlKey = "cheffect:syncServerUrl"
export const syncEnabledKey = "cheffect:syncEnabled"
export const syncServerImportsKey = "cheffect:syncServerImports"

export const loadOrCreateIdentity: Effect.Effect<
  EventLog.Identity["Service"],
  KeyValueStore.KeyValueStoreError | Schema.SchemaError,
  KeyValueStore.KeyValueStore | EventLogEncryption.EventLogEncryption
> = withWebLock(
  identityKey,
  Effect.gen(function* () {
    // Read inside the lock: another tab may have initialized while we waited.
    const kvs = KeyValueStore.toSchemaStore(
      yield* KeyValueStore.KeyValueStore,
      Schema.String,
    )
    const stored = yield* kvs.get(identityKey)
    if (Option.isSome(stored)) {
      return EventLog.decodeIdentityString(stored.value)
    }
    const identity = yield* EventLog.makeIdentity
    yield* kvs.set(identityKey, EventLog.encodeIdentityString(identity))
    return identity
  }),
)

const IdentityLayer = Layer.effect(
  EventLog.Identity,
  loadOrCreateIdentity,
).pipe(
  Layer.provide([
    BrowserKeyValueStore.layerLocalStorage,
    EventLogEncryption.layerSubtle,
  ]),
)

// The identity is generated before the EventLog layer builds, so reading it
// never generates or persists a competing default. Changing it takes effect on
// the next launch.
export const identitySetting = LocalSetting.make({
  key: identityKey,
  schema: Schema.String,
  defaultValue: () => "",
})

export const syncServerUrlSetting = LocalSetting.make({
  key: syncServerUrlKey,
  schema: Schema.OptionFromNullishOr(Schema.String, undefined),
  defaultValue: Option.none,
})

export const syncEnabledSetting = LocalSetting.make({
  key: syncEnabledKey,
  schema: Schema.Boolean,
  defaultValue: () => false,
})

export const resolveSyncUrl = (options: {
  readonly enabled: boolean
  readonly url: Option.Option<string>
  readonly defaultUrl?: Option.Option<string>
}): Option.Option<string> => {
  if (!options.enabled) return Option.none()
  const url = options.url.pipe(
    Option.map((url) => url.trim()),
    Option.filter((url) => url !== ""),
    Option.orElse(() => options.defaultUrl ?? Option.none()),
  )
  return Option.map(url, (url) => url.replace(/^http(s?):/i, "ws$1:"))
}

// Only the combined Docker image sets `VITE_SYNC_SAME_ORIGIN`: its sync server
// is on the same origin as the app, at `/sync`. Outside Vite (node tests)
// `import.meta.env` is undefined.
export const defaultSyncServerUrl = (): Option.Option<string> =>
  import.meta.env?.VITE_SYNC_SAME_ORIGIN === "true"
    ? Option.some(
        `${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/sync`,
      )
    : Option.none()

// The server this device syncs with once sync is on: the setting, or the
// default. Share links carry it, and Enable Sync needs one.
export const serverUrlOf = (
  url: Option.Option<string>,
): Option.Option<string> =>
  resolveSyncUrl({ enabled: true, url, defaultUrl: defaultSyncServerUrl() })

const syncUrlOf = (enabled: boolean, url: Option.Option<string>) =>
  enabled ? serverUrlOf(url) : Option.none<string>()

export const syncUrl: Effect.Effect<Option.Option<string>> = Effect.zipWith(
  syncEnabledSetting.get,
  syncServerUrlSetting.get,
  syncUrlOf,
)

export const syncUrlChanges: Stream.Stream<Option.Option<string>> =
  syncEnabledSetting.changes.pipe(
    Stream.zipLatest(syncServerUrlSetting.changes),
    Stream.map(([enabled, url]) => syncUrlOf(enabled, url)),
    Stream.changes,
  )

// Off by default. The sync server only ever sees encrypted entries, but import
// URLs and video ids go to it in plain text.
export const syncServerImportsSetting = LocalSetting.make({
  key: syncServerImportsKey,
  schema: Schema.Boolean,
  defaultValue: () => false,
})

// The sync URL imports go through, or none for the build's own endpoints.
export const importServerUrl: Effect.Effect<Option.Option<string>> =
  Effect.flatMap(syncServerImportsSetting.get, (imports) =>
    imports ? syncUrl : Effect.succeedNone,
  )

const syncServerProtocols = new Set(["ws:", "wss:", "http:", "https:"])

// A server URL as typed into Settings or carried by a share link: `ws(s)`, or
// `http(s)` mapped to `ws(s)`. Anything else isn't a sync server.
export const parseSyncServerUrl = (input: string): Option.Option<string> => {
  const trimmed = input.trim()
  // URL.hash is empty for a trailing bare #, but WebSocket rejects that too.
  if (trimmed.includes("#")) return Option.none()
  return Option.liftThrowable((url: string) => new URL(url))(trimmed).pipe(
    Option.filter(
      (url) => syncServerProtocols.has(url.protocol) && url.host !== "",
    ),
    Option.map(() => trimmed.replace(/^http(s?):/i, "ws$1:")),
  )
}

// Journal
//
// Effect's IndexedDB journal, except that `destroy` waits for the deletion.
//
// Effect's own `destroy` only requests the deletion, and the journal's open
// connection holds it back until the page unloads. A join writes the new
// identity right after, so a crash in between would leave the old entries to
// upload into the joined collection. The connection gets its own scope so
// `destroy` can close it first. Another tab's journal can still hold the
// deletion back, so that shows the "close other tabs" screen.

const deleteJournal = Effect.callback<void, EventJournal.EventJournalError>(
  (resume) => {
    const request = indexedDB.deleteDatabase(journalDatabaseName)
    request.onblocked = () => setDatabaseBlocked(true)
    request.onsuccess = () => {
      setDatabaseBlocked(false)
      resume(Effect.void)
    }
    request.onerror = () => {
      setDatabaseBlocked(false)
      resume(
        Effect.fail(
          new EventJournal.EventJournalError({
            method: "destroy",
            cause: request.error,
          }),
        ),
      )
    }
  },
)

// The upstream journal opens version 2 without an onblocked hook. Probe that
// open first so an old tab can be explained by the existing blocked screen.
// Abort any upgrade: only the upstream journal may create or migrate stores.
const awaitJournalUpgrade = Effect.callback<
  void,
  EventJournal.EventJournalError
>((resume) => {
  const request = indexedDB.open(journalDatabaseName, 2)
  let abortedUpgrade = false
  let cancelled = false
  request.onblocked = () => {
    if (!cancelled) setDatabaseBlocked(true)
  }
  request.onupgradeneeded = () => {
    abortedUpgrade = true
    request.transaction!.abort()
  }
  request.onsuccess = () => {
    request.result.close()
    if (!cancelled) resume(Effect.void)
  }
  request.onerror = () => {
    if (cancelled) return
    resume(
      abortedUpgrade
        ? Effect.void
        : Effect.fail(
            new EventJournal.EventJournalError({
              method: "open",
              cause: request.error,
            }),
          ),
    )
  }
  return Effect.sync(() => {
    cancelled = true
  })
})

export const layerJournal: Layer.Layer<
  EventJournal.EventJournal,
  EventJournal.EventJournalError
> = Layer.effect(
  EventJournal.EventJournal,
  Effect.gen(function* () {
    const scope = yield* Scope.make()
    yield* Effect.addFinalizer(() => Scope.close(scope, Exit.void))
    const journal = yield* awaitJournalUpgrade.pipe(
      Effect.andThen(
        EventJournal.makeIndexedDb({ database: journalDatabaseName }),
      ),
      Scope.provide(scope),
      Effect.ensuring(Effect.sync(() => setDatabaseBlocked(false))),
    )
    return EventJournal.EventJournal.of({
      ...journal,
      destroy: Scope.close(scope, Exit.void).pipe(
        Effect.andThen(deleteJournal),
      ),
    })
  }),
)

// Handler transaction
//
// Effect runs the handlers of each local write, and of each batch replayed
// from a remote, inside `EventLog.HandlerTransaction`. This one is a readwrite
// transaction over every table, so a batch's table writes commit together,
// and a handler failure in a local write leaves none of them written.
// Handlers that open their own transaction (`withWriteTransaction`) join it.
//
// The transaction may not change the handlers' errors. A handler error passes
// through it wrapped, so it can be told apart from the transaction failing to
// commit, which becomes a defect.

class HandlerError<E> {
  constructor(readonly error: E) {}
}

export const layerHandlerTransaction: Layer.Layer<never, never, QueryBuilder> =
  Layer.effect(
    EventLog.HandlerTransaction,
    Effect.gen(function* () {
      const db = yield* QueryBuilder
      const transaction = db.withTransaction({
        tables: tableNames as Arr.NonEmptyReadonlyArray<TableName>,
        mode: "readwrite",
      })
      return <A, E, R>(effect: Effect.Effect<A, E, R>) =>
        effect.pipe(
          Effect.mapError((error) => new HandlerError(error)),
          transaction,
          Effect.catch((error) =>
            error instanceof HandlerError
              ? Effect.fail(error.error)
              : Effect.die(error),
          ),
        )
    }),
  )

// Layers and atoms

const EventLogLayer = EventLog.layer(
  CheffectEvents,
  Layer.mergeAll(
    RecipesLayer,
    SettingsLayer,
    TimersLayer,
    MealPlanLayer,
    MenusLayer,
    GroceriesLayer,
    AiChatLayer,
  ),
).pipe(
  Layer.provideMerge(layerJournal),
  Layer.provide(layerHandlerTransaction),
  Layer.provide(Layer.succeed(EventLog.CurrentStoreId, storeId)),
)

const makeClient = EventLog.makeClient(CheffectEvents)

export class EventLogClient extends Context.Service<
  EventLogClient,
  Effect.Success<typeof makeClient>
>()("cheffect/EventLog/EventLogClient") {
  static readonly layer = Layer.effect(EventLogClient, makeClient)
}

// Everything that reads and writes the local store: the EventLog with its
// handlers, its client, the identity and the IndexedDB query builder. One
// instance for the app, which `AppServices` provides to the component tree.
export const EventLogServices = EventLogClient.layer.pipe(
  Layer.provideMerge(EventLogLayer),
  Layer.provideMerge(IdentityLayer),
  Layer.provideMerge(QueryBuilder.layer),
  Layer.provideMerge(layerIndexedDb),
  Layer.provideMerge(Reactivity.layer),
)

const remoteLayer = (url: string) =>
  EventLogRemote.layerEncrypted.pipe(
    Layer.provide(
      RpcClient.layerProtocolSocket({ retryTransientErrors: true }),
    ),
    Layer.provide(RpcSerialization.layerSchemaBinary()),
    Layer.provide(BrowserSocket.layerWebSocket(url)),
  )

/**
 * The connection to the sync server, while sync is on. It follows the sync
 * settings: a new URL builds a new remote and releases the old one, and turning
 * sync off releases it. It registers with the EventLog's Registry, which syncs
 * through it.
 */
export class SyncRemote extends Context.Service<
  SyncRemote,
  {
    /** The connected remote, if sync is on */
    readonly current: Effect.Effect<
      Option.Option<EventLogRemote.EventLogRemote["Service"]>
    >
  }
>()("cheffect/EventLog/SyncRemote") {
  static readonly layer = Layer.effect(
    SyncRemote,
    Effect.gen(function* () {
      const context = yield* Effect.context<EventLog.Registry>()
      const current = yield* SubscriptionRef.make(
        Option.none<EventLogRemote.EventLogRemote["Service"]>(),
      )
      yield* syncUrlChanges.pipe(
        Stream.switchMap((url) =>
          Option.match(url, {
            onNone: () =>
              Stream.fromEffect(SubscriptionRef.set(current, Option.none())),
            onSome: (url) =>
              Stream.fromEffect(
                Effect.gen(function* () {
                  const remote = yield* Layer.build(remoteLayer(url)).pipe(
                    Effect.provideContext(context),
                  )
                  yield* SubscriptionRef.set(
                    current,
                    Option.some(
                      Context.get(remote, EventLogRemote.EventLogRemote),
                    ),
                  )
                  return yield* Effect.never
                }).pipe(
                  Effect.ensuring(SubscriptionRef.set(current, Option.none())),
                  Effect.tapCause(Effect.logWarning),
                  Effect.scoped,
                  Effect.ignore,
                ),
              ),
          }),
        ),
        Stream.runDrain,
        Effect.forkScoped,
      )
      return SyncRemote.of({ current: SubscriptionRef.get(current) })
    }),
  )
}

// Durability barrier
//
// The journal entry and the handler's table writes commit separately, the
// latter in the `cheffect` database. A readonly transaction over the same
// stores can't start until those writes have committed, so waiting for one on
// each database means an awaited write is on disk before navigation or unload.

const journalConnections = new WeakMap<IDBFactory, Promise<IDBDatabase>>()

const openJournal = (indexedDB: IDBFactory): Promise<IDBDatabase> => {
  let pending = journalConnections.get(indexedDB)
  if (pending === undefined) {
    pending = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open(journalDatabaseName)
      request.onupgradeneeded = () => {
        // Only the journal layer creates its database.
        request.transaction?.abort()
        reject(new Error("the event journal database does not exist yet"))
      }
      request.onerror = () => reject(request.error)
      request.onsuccess = () => {
        const connection = request.result
        connection.onversionchange = () => {
          connection.close()
          journalConnections.delete(indexedDB)
        }
        resolve(connection)
      }
    })
    journalConnections.set(indexedDB, pending)
    pending.catch(() => {
      journalConnections.delete(indexedDB)
    })
  }
  return pending
}

const awaitReadonly = (
  connection: IDBDatabase,
  stores: ReadonlyArray<string>,
) =>
  new Promise<void>((resolve, reject) => {
    const transaction = connection.transaction(stores, "readonly")
    transaction.oncomplete = () => resolve()
    transaction.onerror = () => reject(transaction.error)
    transaction.onabort = () => reject(transaction.error)
    transaction.objectStore(stores[0]).openKeyCursor()
  })

const barrierError = (cause: unknown) =>
  new IndexedDbQueryError({ reason: "TransactionError", cause })

export const durabilityBarrier: Effect.Effect<
  void,
  IndexedDbQueryError,
  QueryBuilder | IndexedDb.IndexedDb
> = Effect.gen(function* () {
  const db = yield* QueryBuilder
  const { indexedDB } = yield* IndexedDb.IndexedDb
  yield* Effect.tryPromise({
    try: () => awaitReadonly(db.database.current, tableNames),
    catch: barrierError,
  })
  yield* Effect.tryPromise({
    try: () =>
      openJournal(indexedDB).then((c) => awaitReadonly(c, ["entries"])),
    catch: barrierError,
  })
})

// Writes
//
// Every write ends with the durability barrier, so there is no second
// "persisted" API to forget. Effects that write (atoms, the AI tools, the
// extraction manager, the dev seed) use `writeEvent`, or `writeEvents` for
// many at once; components write through Commands that call them.

const writeUnbarriered = (
  payload: EventPayload,
): Effect.Effect<void, EventJournal.EventJournalError, EventLog.EventLog> =>
  EventLog.EventLog.use((_) =>
    _.write({ schema: CheffectEvents, ...payload } as any),
  )

export const writeEvent = (
  payload: EventPayload,
): Effect.Effect<
  void,
  EventJournal.EventJournalError | IndexedDbQueryError,
  EventLog.EventLog | QueryBuilder | IndexedDb.IndexedDb
> => writeUnbarriered(payload).pipe(Effect.andThen(durabilityBarrier))

// Batches
//
// `writeEvents` writes the same events, in the same order, as calling
// `writeEvent` on each, with one handler transaction, one journal transaction
// and one durability barrier. If a handler fails, none of them are written.

export const writeEvents = (
  payloads: ReadonlyArray<EventPayload>,
): Effect.Effect<
  void,
  EventJournal.EventJournalError | IndexedDbQueryError,
  EventLog.EventLog | QueryBuilder | IndexedDb.IndexedDb
> =>
  Effect.gen(function* () {
    if (!Arr.isReadonlyArrayNonEmpty(payloads)) return
    yield* EventLog.EventLog.use((_) =>
      _.writeMany({ schema: CheffectEvents, events: payloads }),
    )
    yield* durabilityBarrier
  })
