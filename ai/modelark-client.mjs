// Server-side ModelArk transport. No requests are made on import.
const BASE = "https://ark.ap-southeast.bytepluses.com/api/v3";
export function createModelArk({apiKey, model, fetchImpl = globalThis.fetch, timeoutMs = 30000} = {}) {
  function configured() { return Boolean(apiKey && model); }
  async function request(path, body) {
    if (!configured()) throw new Error("ModelArk is not configured");
    const response = await fetchImpl(BASE + path, {
      method: body === undefined ? "GET" : "POST",
      headers: {Authorization: "Bearer " + apiKey, "Content-Type": "application/json"},
      redirect: "error",
      signal: AbortSignal.timeout(timeoutMs),
      ...(body === undefined ? {} : {body: JSON.stringify(body)})
    });
    if (!response.ok) throw new Error("ModelArk HTTP " + response.status);
    return response.json();
  }
  return {
    configured,
    async submit({prompt}) {
      if (typeof prompt !== "string" || !prompt.trim() || prompt.length >= 5000) throw new Error("Invalid video prompt");
      const result = await request("/contents/generations/tasks", {model, content: [{type:"text", text:prompt.trim()}]});
      if (typeof result.id !== "string" || !result.id) throw new Error("Missing provider task ID");
      return {id:result.id};
    },
    async status(id) {
      if (typeof id !== "string" || !/^[a-zA-Z0-9_-]{1,128}$/.test(id)) throw new Error("Invalid task ID");
      const result = await request("/contents/generations/tasks/" + encodeURIComponent(id));
      return {id, status:result.status, videoUrl:result.content?.video_url ?? null};
    }
  };
}
