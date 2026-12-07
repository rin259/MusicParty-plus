import client from './client';

/** 刷新可能要多探几页，给足时间；普通接口仍用默认的 10s。 */
export const REVALIDATE_TIMEOUT_MS = 45000;

export const musicApi = {
    // 搜索歌曲（关键词走 query：歌名含 "/" 时不会再 404）
    search: (platform, keyword, offset = 0, limit = 30, config = {}) =>
        client.get('/api/search', {
            params: { platform, q: keyword, offset, limit },
            ...config
        }),

    // 四源健康探测（服务端 60s 缓存）
    sourcesHealth: (config = {}) => client.get('/api/sources/health', config),

    // 粘贴链接解析
    resolveLink: (url, config = {}) => client.get('/api/resolve', { params: { url }, ...config }),

    // 获取歌词
    getLyric: (platform, songId) => client.get(`/api/music/lyric/${platform}/${songId}`),

    // 获取用户歌单
    getUserPlaylists: (platform, userId, refresh = false) =>
        client.get(`/api/user/playlists/${platform}/${userId}`, { params: refresh ? { refresh: true } : {} }),

    /**
     * 刷新用的重取：只带锚点、已加载条数和少量探针，请求体大小与歌单规模无关。
     * 万级歌单也不会因此变成大请求。
     */
    revalidatePlaylistPage: (platform, playlistId, cursor, limit) =>
        client.post(`/api/playlist/revalidate/${platform}/${encodeURIComponent(playlistId)}`,
            { ...cursor, limit }, { raw: true, timeout: REVALIDATE_TIMEOUT_MS }),

    // 获取歌单详情 (分页)
    getPlaylistSongsPage: (platform, playlistId, offset, limit, refresh = false) =>
        client.get(`/api/playlist/songs/${platform}/${encodeURIComponent(playlistId)}`,
            { params: { offset, limit, ...(refresh ? { refresh: true } : {}) }, raw: true }),

    // 搜索用户
    searchUser: (platform, keyword) => client.get(`/api/user/search/${platform}`, { params: { keyword } }),
    soundcloudOauthStatus: () => client.get('/api/soundcloud/oauth/status'),
    // JSON 模式：返回 {url, state}，前端打开弹窗后按 state 轮询结果
    soundcloudOauthStart: () => client.get('/api/soundcloud/oauth/start/json'),
    soundcloudOauthResult: (state) => client.get('/api/soundcloud/oauth/result', { params: { state } }),

    // 搜索专辑（query 参数，含 "/" 的专辑名不会再 404）
    searchAlbums: (platform, keyword) => client.get('/api/search/albums', { params: { platform, q: keyword } }),

    // 获取专辑歌曲
    getAlbumSongs: (platform, albumId) => client.get(`/api/album/songs/${platform}/${albumId}`)
};
