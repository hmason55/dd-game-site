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

class DraftWorkspace extends HTMLElement {
    #compact = window.matchMedia("(max-width: 899px)");
    #abort;
    #sizes;
    #changes;
    #nav;
    #jump;
    #fields;
    #preview;
    #headings = [];
    #draft;
    #lastField;
    #editScroll = 0;

    connectedCallback() {
        queueMicrotask(() => {
            if (this.isConnected && !this.#abort) this.#connect();
        });
    }

    disconnectedCallback() {
        this.#abort?.abort();
        this.#sizes?.disconnect();
        this.#changes?.disconnect();
        this.#abort = undefined;
    }

    #connect() {
        this.#nav = this.querySelector(".workspace-navigation");
        this.#jump = this.querySelector(".workspace-jump select");
        this.#fields = this.querySelector("#draft-fields");
        this.#preview = this.querySelector("#draft-preview");
        if (!this.#nav || !this.#jump || !this.#fields || !this.#preview) return;

        this.#abort = new AbortController();
        const { signal } = this.#abort;
        this.#nav.hidden = false;
        this.#jump.addEventListener("change", () => this.#jumpToSection(), { signal });
        this.#nav.addEventListener("click", event => {
            const view = event.target.closest("button[data-workspace-view]")?.dataset.workspaceView;
            if (view) this.#switchView(view);
        }, { signal });
        this.#fields.addEventListener("focusin", event => {
            if (this.dataset.view !== "preview") this.#lastField = event.target;
        }, { signal });
        this.#compact.addEventListener("change", () => {
            if (this.#compact.matches && this.#fields.contains(document.activeElement)) this.#setView("edit");
        }, { signal });

        const toolbar = this.parentElement.querySelector(".app-toolbar");
        this.#sizes = new ResizeObserver(() => this.#measure(toolbar));
        this.#sizes.observe(this.#nav);
        if (toolbar) this.#sizes.observe(toolbar);
        this.#measure(toolbar);

        this.#changes = new MutationObserver(() => this.#refreshSections());
        this.#changes.observe(this, { attributes: true, attributeFilter: ["data-draft-revision", "data-draft-kind"] });
        this.#changes.observe(this.#fields, { childList: true });
        this.#refreshSections();
    }

    #measure(toolbar) {
        this.style.setProperty("--file-toolbar-height", (toolbar?.offsetHeight ?? 0) + "px");
        this.style.setProperty("--draft-nav-height", this.#nav.offsetHeight + "px");
    }

    #refreshSections() {
        const draft = this.dataset.draftRevision + ":" + this.dataset.draftKind;
        if (draft !== this.#draft) {
            this.#draft = draft;
            this.#lastField = undefined;
            this.#editScroll = 0;
            this.#setView("edit");
        }

        this.#headings = Array.from(this.#fields.querySelectorAll(":scope > section > h2"));
        const labels = this.#headings.map(heading => heading.textContent.trim());
        if (this.#jump.options.length === labels.length + 1
            && labels.every((label, index) => this.#jump.options[index + 1].text === label)) return;

        this.#jump.replaceChildren(new Option("Choose a section", ""), ...labels.map((label, index) => new Option(label, String(index))));
    }

    #jumpToSection() {
        if (!this.#jump.value) return;
        const target = this.#headings[Number(this.#jump.value)];
        this.#jump.selectedIndex = 0;
        if (!target) return;

        this.#setView("edit");
        this.#focusAndReveal(target);
    }

    #switchView(view) {
        if (view === this.dataset.view) return;
        if (view === "preview") {
            this.#editScroll = window.scrollY;
            this.#setView(view);
            this.#focusAndReveal(this.dataset.draftKind === "Event"
                ? this.querySelector("#event-choice-preview") ?? this.#preview
                : this.#preview);
            return;
        }

        this.#setView(view);
        window.scrollTo(0, this.#editScroll);
        if (this.#lastField?.isConnected) {
            this.#lastField.focus({ preventScroll: true });
        } else {
            this.#fields.focus({ preventScroll: true });
        }
    }

    #setView(view) {
        this.dataset.view = view;
        for (const button of this.#nav.querySelectorAll("button[data-workspace-view]")) {
            button.setAttribute("aria-pressed", String(button.dataset.workspaceView === view));
        }
    }

    #focusAndReveal(target) {
        if (!target.hasAttribute("tabindex")) target.tabIndex = -1;
        target.focus({ preventScroll: true });
        const stickyHeight = this.#nav.offsetHeight + (this.parentElement.querySelector(".app-toolbar")?.offsetHeight ?? 0);
        const top = target.getBoundingClientRect().top + window.scrollY - stickyHeight - 8;
        window.scrollTo(0, top);
    }
}

customElements.define("draft-workspace", DraftWorkspace);
