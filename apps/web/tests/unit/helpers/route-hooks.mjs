import { registerHooks } from "node:module";

// Next route handler'larını `node --test` içinde gerçek haliyle çalıştırmak için modül çözümleme kancaları.
// - "@/..." yolları apps/web altındaki .ts/.tsx dosyalarına çözülür (Next'in tsconfig paths'i gibi).
// - Uzantısız göreli içe aktarmalar (ör. @lumimate/shared içindeki "./tasks") .ts/.tsx/index.ts ile denenir.
// - "next/server" Node ESM'in istediği uzantılı yola çevrilir.
// - stubs: belirtilen modüller verilen kaynak kodla değiştirilir (ağ, veritabanı ve sağlayıcıya gidilmez).
//   Kaynak içinde `__real__` geçerse gerçek modülün URL'siyle değiştirilir; `export * from "__real__"` ile yalnız bazı
//   export'lar ezilebilir.

const WEB_ROOT = new URL("../../../", import.meta.url);
const EXTENSIONS = [".ts", ".tsx", "/index.ts"];

function resolveWithExtensions(specifier, context, nextResolve) {
  try {
    return nextResolve(specifier, context);
  } catch (error) {
    if (error?.code !== "ERR_MODULE_NOT_FOUND" || /\.[cm]?[jt]sx?$|\.json$/.test(specifier)) throw error;
    for (const extension of EXTENSIONS) {
      try {
        return nextResolve(`${specifier}${extension}`, context);
      } catch {
        // Sonraki uzantıyı dene.
      }
    }
    throw error;
  }
}

export function registerRouteHooks(stubs = {}) {
  registerHooks({
    resolve(specifier, context, nextResolve) {
      if (specifier === "next/server") return nextResolve("next/server.js", context);
      const local = specifier.startsWith("@/") ? new URL(specifier.slice(2), WEB_ROOT).href : null;
      if (Object.hasOwn(stubs, specifier)) {
        const real = local ? resolveWithExtensions(local, context, nextResolve).url : null;
        const source = real ? stubs[specifier].replaceAll("__real__", real) : stubs[specifier];
        return { url: `data:text/javascript,${encodeURIComponent(source)}`, shortCircuit: true };
      }
      return resolveWithExtensions(local ?? specifier, context, nextResolve);
    },
  });
}

/**
 * Supabase sunucu istemcisi sahtesi. tables[table](chain) her sorgu zinciri için { data, error } döner; chain.ops
 * çağrılan builder metotlarını ([ad, ...argümanlar]) tutar. rpc[name](args) aynı biçimde döner.
 */
export function fakeSupabase({ user = { id: "user-1" }, tables = {}, rpc = {} } = {}) {
  const calls = [];
  const client = {
    auth: {
      getUser: async () => ({ data: { user }, error: null }),
      // Route'lar kimliği getClaims ile (yerel JWT doğrulaması) alır; oturum yoksa data null döner.
      getClaims: async () => ({ data: user ? { claims: { sub: user.id } } : null, error: null }),
    },
    rpc: async (name, args) => {
      calls.push({ kind: "rpc", name, args });
      return rpc[name] ? rpc[name](args) : { data: null, error: null };
    },
    from(table) {
      const chain = { kind: "from", table, ops: [] };
      calls.push(chain);
      const result = () => Promise.resolve(tables[table] ? tables[table](chain) : { data: null, error: null });
      const builder = new Proxy(
        {},
        {
          get(_, prop) {
            if (prop === "then") return (resolve, reject) => result().then(resolve, reject);
            if (prop === "maybeSingle" || prop === "single") {
              return () => {
                chain.ops.push([prop]);
                return result();
              };
            }
            return (...args) => {
              chain.ops.push([prop, ...args]);
              return builder;
            };
          },
        },
      );
      return builder;
    },
  };
  globalThis.__routeSupabase = () => client;
  return calls;
}

export const SUPABASE_SERVER_STUB = "export async function createClient() { return globalThis.__routeSupabase(); }";
