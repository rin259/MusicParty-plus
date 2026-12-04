/**
 * 刷新的差异计算：把「服务端新顺序里锚点之后的一段」并回本地列表。
 *
 * 单独抽出来是因为这块最容易写错又最难在界面上看出来：漏插一条只是少了歌，
 * 重插一条就是重复。规则固定为——锚点不动，新内容只出现在锚点之后。
 */
export function toFingerprint(song) {
    return { id: String(song?.id ?? ''), name: song?.name ?? '', artists: song?.artists || [] };
}

/**
 * @returns {{ songs: object[], confirmed: number, added: number, appendedToSeen: boolean }}
 */
export function reconcileAfterAnchor(baseline, seen, raw, platform) {
    const known = new Set(baseline.map(song => `${song.platform || platform}:${song.id}`));
    const anchorId = seen.length ? String(seen[seen.length - 1].id) : null;
    const out = [];
    let spliced = false;
    let added = 0;

    // 这一页里出现过的 id：已经排在基线更后面的，不要在这里再插一次
    const inPage = new Set(raw.map(incoming => `${incoming.platform || platform}:${incoming.id}`));

    for (const song of baseline) {
        const songKey = `${song.platform || platform}:${song.id}`;
        if (spliced && inPage.has(songKey)) continue; // 由锚点后的插入负责，避免重复
        // 服务端这一页带着它：用新字段覆盖旧字段（改名、换封面等），位置不动
        const fresh = raw.find(incoming => `${incoming.platform || platform}:${incoming.id}` === songKey);
        out.push(fresh ? { ...song, ...fresh } : song);
        if (!spliced && anchorId && String(song.id) === anchorId) {
            spliced = true;
            for (const incoming of raw) {
                const key = `${incoming.platform || platform}:${incoming.id}`;
                const existing = baseline.find(row => `${row.platform || platform}:${row.id}` === key);
                if (existing) continue; // 已在基线里，位置由它自己那一步决定
                out.push({ ...incoming, platform: incoming.platform || platform });
                added++;
            }
        }
    }
    // 锚点还没在当前列表里（首次加载就被删了等）：整页追加到末尾
    if (!spliced) {
        for (const incoming of raw) {
            const key = `${incoming.platform || platform}:${incoming.id}`;
            out.push({ ...incoming, platform: incoming.platform || platform });
            if (!known.has(key)) added++;
        }
    }
    return { songs: out, confirmed: raw.length, added, appendedToSeen: true };
}

/** 本轮没被确认、且已经被删掉的尾部条目，收尾时一并去掉。 */
export function trimUnconfirmedTail(songs, seen, confirmed) {
    if (confirmed <= 0) return songs;
    return songs.slice(0, Math.min(songs.length, seen.length));
}
