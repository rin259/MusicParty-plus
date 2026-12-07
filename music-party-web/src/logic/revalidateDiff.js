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
    let removed = 0;
    const known = new Set(baseline.map(song => `${song.platform || platform}:${song.id}`));
    const anchorId = seen.length ? String(seen[seen.length - 1].id) : null;
    const out = [];
    let spliced = false;
    let added = 0;

    for (const song of baseline) {
        const songKey = `${song.platform || platform}:${song.id}`;
        // 服务端这一页带着它：用新字段覆盖旧字段（改名、换封面等），位置不动
        const fresh = raw.find(incoming => `${incoming.platform || platform}:${incoming.id}` === songKey);
        out.push(fresh ? { ...song, ...fresh } : song);
        if (!spliced && anchorId && String(song.id) === anchorId) {
            spliced = true;
            // 锚点之后就是服务端的真实顺序：本页里排在锚点之后的条目原样照搬。
            // 页里不含锚点（整页都在锚点后）时从第一条起。
            const anchorPos = raw.findIndex(incoming => `${incoming.platform || platform}:${incoming.id}` === songKey);
            for (const incoming of raw.slice(anchorPos < 0 ? 0 : anchorPos + 1)) {
                const key = `${incoming.platform || platform}:${incoming.id}`;
                // 已经在 out 里说明它是基线中排在锚点前的条目，别重复
                if (out.some(row => `${row.platform || platform}:${row.id}` === key)) continue;
                out.push({ ...incoming, platform: incoming.platform || platform });
                if (!known.has(key)) added++;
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
    return { songs: out, confirmed: raw.length, added, removed, appendedToSeen: true };
}

/** 本轮没被确认、且已经被删掉的尾部条目，收尾时一并去掉。 */
export function trimUnconfirmedTail(songs, seen, confirmed) {
    if (confirmed <= 0) return songs;
    return songs.slice(0, Math.min(songs.length, seen.length));
}

/**
 * 构建刷新线索：锚点 + 已加载条数 + 少量探针。
 *
 * 请求体必须与歌单规模无关，否则万级歌单会变成几百 KB 的 POST，还得在服务端
 * 做 O(n) 比对。探针只用来判断「当前页在锚点哪一侧」，取首/四分位/尾即可。
 */
export function buildRevalidateCursor(songs, platform) {
    if (!Array.isArray(songs) || songs.length === 0) {
        return { anchorId: null, size: 0, probes: [] };
    }
    const probes = [];
    const marks = [0, 0.25, 0.5, 0.75, 1];
    for (const ratio of marks) {
        const index = Math.min(songs.length - 1, Math.floor((songs.length - 1) * ratio));
        const id = String(songs[index]?.id ?? '');
        if (id && !probes.includes(id)) probes.push(id);
    }
    return {
        anchorId: String(songs[songs.length - 1]?.id ?? ''),
        size: songs.length,
        probes
    };
}

/**
 * 头部合并：新收藏通常插在列表最前面，而锚点续取只覆盖「锚点之后」，
 * 永远看不到开头的新增。这里专门取一页开头，把没见过的按源顺序放到最前。
 *
 * 只接受「在第一个已知曲目之前」的新条目，避免把中间的顺序打乱。
 */
export function reconcileHead(existing, raw, platform) {
    if (!Array.isArray(raw) || raw.length === 0) return { songs: existing, added: 0 };
    const known = new Set(existing.map(song => `${song.platform || platform}:${song.id}`));
    // 整页都陌生说明这不是「同一列表往前挪」——可能是源换了、上游抽风或分页游标错。
    // 只有至少撞到一条见过的，才敢把前面的当成新增。
    const overlaps = raw.some(song => known.has(`${song.platform || platform}:${song.id}`));
    if (!overlaps && existing.length > 0) return { songs: existing, added: 0 };

    const prepend = [];
    for (const incoming of raw) {
        const key = `${incoming.platform || platform}:${incoming.id}`;
        if (known.has(key)) break; // 已经撞到见过的，后面都是老内容
        prepend.push({ ...incoming, platform: incoming.platform || platform });
    }
    if (prepend.length === 0) return { songs: existing, added: 0 };
    return { songs: [...prepend, ...existing], added: prepend.length };
}
