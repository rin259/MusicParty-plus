const TIME_TAG_RE = /\[(\d{2,}):(\d{2})(?:\.(\d{2,3}))?\]/g;

export const parseLyrics = (lrcString) => {
    if (!lrcString) return [];
    const lines = lrcString.split('\n');
    const entries = [];
    let order = 0;

    for (const rawLine of lines) {
        const matches = [...rawLine.matchAll(TIME_TAG_RE)];
        if (!matches.length) continue;
        const text = rawLine.replace(TIME_TAG_RE, '').trim();
        if (!text) continue;
        for (const match of matches) {
            const min = parseInt(match[1], 10);
            const sec = parseInt(match[2], 10);
            const ms = match[3] ? parseInt(match[3].padEnd(3, '0'), 10) : 0;
            const time = min * 60 * 1000 + sec * 1000 + ms;
            entries.push({ time, text, order: order++ });
        }
    }

    entries.sort((a, b) => (a.time - b.time) || (a.order - b.order));
    return entries.map(({ time, text }, id) => ({ id, time, text }));
};
