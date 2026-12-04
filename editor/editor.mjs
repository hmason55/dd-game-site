/** Saves a generated text document or Blazor byte array in the browser. */
export function download(name, contentType, content) {
    const url = URL.createObjectURL(new Blob([content], { type: contentType }));
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Lists names without sending draft contents to the editor. Existing entries need no migration. */
export function listWorkingCopies(key) {
    const prefix = key + "draft.";
    const names = {};
    for (let index = 0; index < localStorage.length; index++) {
        const storageKey = localStorage.key(index);
        if (!storageKey?.startsWith(prefix)) continue;
        const id = storageKey.slice(prefix.length);
        if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(id)) continue;
        names[id] = workingCopyName(localStorage.getItem(storageKey), id);
    }
    return new Blob([JSON.stringify({ ActiveId: sessionStorage.getItem(key + "active"), Names: names })]);
}

function workingCopyName(document, id) {
    try {
        const name = JSON.parse(document)?.Name;
        if (typeof name === "string" && name.trim()) return name;
    } catch { /* Keep the entry visible so it can be retried. */ }
    return "Draft " + id.slice(0, 8);
}

/** Streams just the draft the author is opening through Blazor's size-bounded transport. */
export function loadWorkingCopy(key, id) {
    return new Blob([localStorage.getItem(key + "draft." + id) ?? "null"]);
}

let scrollTimer;
let activeSectionKey;

/** Saves changed documents and restores the selected document's position when switching. */
export function saveWorkingCopies(key, drafts, activeId) {
    for (const [id, document] of drafts) localStorage.setItem(key + "draft." + id, document);
    sessionStorage.setItem(key + "active", activeId);
    const nextSectionKey = key + "scroll." + activeId;
    if (activeSectionKey === nextSectionKey) return;
    clearTimeout(scrollTimer);
    if (activeSectionKey) sessionStorage.setItem(activeSectionKey, String(window.scrollY));
    else window.addEventListener("scroll", rememberWorkingSection, { passive: true });
    activeSectionKey = nextSectionKey;
    const position = Number(sessionStorage.getItem(nextSectionKey));
    requestAnimationFrame(() => window.scrollTo(0, position));
}

function rememberWorkingSection() {
    clearTimeout(scrollTimer);
    scrollTimer = setTimeout(() => {
        try { sessionStorage.setItem(activeSectionKey, String(window.scrollY)); }
        catch { /* Document recovery remains independent of scroll position. */ }
    }, 100);
}
