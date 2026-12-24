export async function api(path, options) {
  const r = await fetch(
    "/api" + path,
    options && {
      ...options,
      headers: { "content-type": "application/json" },
      body: options.body && JSON.stringify(options.body),
    },
  );
  if (!r.ok) throw new Error((await r.json()).error);
  return r.status === 204 ? null : r.json();
}
