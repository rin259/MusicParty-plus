import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const WEB_ROOT = fileURLToPath(new URL('..', import.meta.url));
const USER_MP3_PATH = process.env.PREVIEW_MP3 || '';
const USER_MP3_NAME = USER_MP3_PATH
    ? path.basename(USER_MP3_PATH)
    : '捕风捉影 (Grasping at Shadows · Extended Mix)';

const TRACK_1_LRC = [
    '[00:00.00]Every time I made a promise',
    '[00:03.20]We\'d always let it slip',
    '[00:06.50]Almost like a kink',
    '[00:10.00]We can\'t stop validating',
    '[00:13.40]Chasing shadows in the neon haze',
    '[00:16.80]Waiting for the frequency to align',
    '[00:20.20]Circles widen across the quiet room',
    '[00:23.60]Holding onto every fading glow',
    '[00:27.00]Every time I made a promise',
    '[00:30.40]We\'d always let it slip',
    '[00:33.80]Almost like a kink',
    '[00:37.20]We can\'t stop validating',
    '[00:40.60]Drifting through the low-end pulse tonight',
    '[00:44.00]Let the midnight radio carry us home'
].join('\n');

const TRACK_1_TLYRIC = [
    '[by:DemoTranslator]',
    '[00:00.00]每当我作出承诺',
    '[00:03.20]承诺总会从我们的指尖溜走',
    '[00:06.50]',
    '[00:10.00]我们总是在寻求验证',
    '[00:13.40]在霓虹薄雾里捕风捉影',
    '[00:16.80]等待频率再次重合的瞬间',
    '[00:20.20]声波在寂静的房间里层层扩散',
    '[00:23.60]握紧每一束渐渐远去的微光',
    '[00:27.00]每当我作出承诺',
    '[00:30.40]承诺总会从我们的指尖溜走',
    '[00:33.80]几乎如同些怪癖',
    '[00:37.20]我们总是在寻求验证',
    '[00:40.60]今夜随低频脉动缓缓漂浮',
    '[00:44.00]让深夜电台载我们归去'
].join('\n');

function buildDemoYrc(lrcStr) {
    const lines = lrcStr.split('\n');
    const out = [];
    for (let i = 0; i < lines.length; i++) {
        const m = lines[i].match(/^\[(\d+):(\d+)\.(\d+)\](.*)$/);
        if (!m) continue;
        const start = Number(m[1]) * 60000 + Number(m[2]) * 1000 + Number(m[3].padEnd(3, '0'));
        let nextStart = start + 3200;
        if (i + 1 < lines.length) {
            const nm = lines[i + 1].match(/^\[(\d+):(\d+)\.(\d+)\]/);
            if (nm) nextStart = Number(nm[1]) * 60000 + Number(nm[2]) * 1000 + Number(nm[3].padEnd(3, '0'));
        }
        const totalDur = Math.max(800, nextStart - start - 200);
        const tokens = m[4].match(/\S+\s*/g) || [m[4]];
        const step = Math.floor(totalDur / tokens.length);
        let cursor = start;
        const body = tokens.map((tok, idx) => {
            const dur = idx === tokens.length - 1 ? Math.max(120, start + totalDur - cursor) : Math.max(120, step);
            const seg = `(${cursor},${dur},0)${tok}`;
            cursor += dur;
            return seg;
        }).join('');
        out.push(`[${start},${totalDur}]${body}`);
    }
    return out.join('\n');
}

const TRACK_1_YRC = buildDemoYrc(TRACK_1_LRC);
const TRACK_1_YTLRC = TRACK_1_TLYRIC;

const TRACK_2_LRC = [
    '[00:00.00]夜风吹过安静的观测站窗口',
    '[00:03.50]远方电台传来微弱的脉冲信号',
    '[00:07.00]橙色圆弧沿着封面缓缓向外扩散',
    '[00:10.50]每一句歌词像潮水般沿弧线轻轻上浮',
    '[00:14.00]临界阻尼弹簧带动队列逐层错峰抬升',
    '[00:17.50]景深虚化把注意力收束到此刻的焦点',
    '[00:21.00]右下角的电平表仍在安静记录声压变化',
    '[00:24.50]直到下一段旋律重新点亮整个房间'
].join('\n');

const DEMO_TRACKS = [
    {
        music: {
            id: 'demo-1',
            platform: 'netease',
            name: USER_MP3_NAME,
            artists: ['rubenmccarter', '马马鱼子', 'Org3 Collective', 'Midnight Telemetry', 'Acoustic Lab'],
            coverUrl: '/media/demo-cover-1.svg',
            url: '/media/demo-track-1.mp3',
            duration: 240000
        },
        enqueuedById: 'demo-when',
        enqueuedByName: 'when',
        lyric: TRACK_1_LRC,
        tlyric: TRACK_1_TLYRIC,
        yrc: TRACK_1_YRC,
        ytlrc: TRACK_1_YTLRC
    },
    {
        music: {
            id: 'demo-2',
            platform: 'netease',
            name: 'Midnight Signal (深夜电台)',
            artists: ['MusicParty Ensemble'],
            coverUrl: '/media/demo-cover-2.svg',
            url: '/media/demo-track-2.wav',
            duration: 30000
        },
        enqueuedById: 'demo-when',
        enqueuedByName: 'when',
        lyric: TRACK_2_LRC
    },
    {
        music: {
            id: 'demo-3',
            platform: 'bilibili',
            name: 'Sub-Bass Calibration (No Lyric)',
            artists: ['Acoustic Lab'],
            coverUrl: '/media/demo-cover-3.svg',
            url: '/media/demo-track-1.wav',
            duration: 36000
        },
        enqueuedById: 'demo-when',
        enqueuedByName: 'when',
        lyric: ''
    }
];

function makeCoverSvg(title, c1, c2, accent) {
    return `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640" viewBox="0 0 640 640">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="${c1}"/>
      <stop offset="60%" stop-color="${c2}"/>
      <stop offset="100%" stop-color="#090c14"/>
    </linearGradient>
    <radialGradient id="glow" cx="55%" cy="38%" r="46%">
      <stop offset="0%" stop-color="${accent}" stop-opacity="0.55"/>
      <stop offset="100%" stop-color="${accent}" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <rect width="640" height="640" fill="url(#bg)"/>
  <rect width="640" height="640" fill="url(#glow)"/>
  <rect x="86" y="92" width="120" height="310" rx="6" fill="rgba(220,245,255,0.14)"/>
  <rect x="116" y="130" width="60" height="120" rx="4" fill="rgba(235,255,248,0.68)"/>
  <circle cx="348" cy="240" r="96" fill="#0d111a" opacity="0.88"/>
  <path d="M180 640 C190 420 250 340 340 340 C435 340 480 420 492 640 Z" fill="#090b12"/>
  <circle cx="360" cy="232" r="44" fill="#c7d2fe" opacity="0.72"/>
  <circle cx="340" cy="222" r="54" fill="#111624" opacity="0.86"/>
  <text x="596" y="590" text-anchor="end" font-family="sans-serif" font-size="38" font-weight="700" fill="rgba(255,255,255,0.34)">${title}</text>
</svg>`;
}

/**
 * Generates a pleasant in-memory PCM WAV loop with sub-bass pulse, warm pad chord,
 * and subtle hi-hat shimmer so AnalyserNode produces realistic LOW/MID/HIGH telemetry.
 */
function synthesizeDemoWav(durationSec = 24, rootHz = 110) {
    const sampleRate = 22050;
    const numSamples = sampleRate * durationSec;
    const buffer = Buffer.alloc(44 + numSamples * 2);

    buffer.write('RIFF', 0);
    buffer.writeUInt32LE(36 + numSamples * 2, 4);
    buffer.write('WAVE', 8);
    buffer.write('fmt ', 12);
    buffer.writeUInt32LE(16, 16);
    buffer.writeUInt16LE(1, 20);
    buffer.writeUInt16LE(1, 22);
    buffer.writeUInt32LE(sampleRate, 24);
    buffer.writeUInt32LE(sampleRate * 2, 28);
    buffer.writeUInt16LE(2, 32);
    buffer.writeUInt16LE(16, 34);
    buffer.write('data', 36);
    buffer.writeUInt32LE(numSamples * 2, 40);

    let noiseState = 1234567;
    const nextNoise = () => {
        noiseState = (noiseState * 1664525 + 1013904223) >>> 0;
        return (noiseState / 0xffffffff) * 2 - 1;
    };

    const chords = [
        [rootHz, rootHz * 1.2, rootHz * 1.5, rootHz * 1.8],
        [rootHz * 0.89, rootHz * 1.12, rootHz * 1.33, rootHz * 1.68],
        [rootHz * 0.79, rootHz * 1.0, rootHz * 1.2, rootHz * 1.5],
        [rootHz * 0.94, rootHz * 1.18, rootHz * 1.41, rootHz * 1.78]
    ];

    for (let i = 0; i < numSamples; i++) {
        const t = i / sampleRate;
        const beat = (t * 2) % 1; // 120 BPM
        const chordIdx = Math.floor(t / 4) % chords.length;
        const chord = chords[chordIdx];

        // Sub-bass kick on every beat
        const kickEnv = Math.exp(-beat * 11);
        const kickFreq = 46 + 90 * Math.exp(-beat * 28);
        const kick = Math.sin(2 * Math.PI * kickFreq * beat) * kickEnv * 0.42;

        // Warm chord pad in mid frequencies
        let pad = 0;
        for (let c = 0; c < chord.length; c++) {
            pad += Math.sin(2 * Math.PI * chord[c] * t + c * 0.7) * 0.09;
        }
        pad *= 0.85 + 0.15 * Math.sin(2 * Math.PI * 0.25 * t);

        // Soft off-beat hi-hat shimmer for HIGH band telemetry
        const hatPhase = (t * 4 + 0.5) % 1;
        const hatEnv = Math.exp(-hatPhase * 32);
        const hat = nextNoise() * hatEnv * 0.12;

        const sample = Math.max(-0.95, Math.min(0.95, kick + pad + hat));
        buffer.writeInt16LE(Math.round(sample * 32767), 44 + i * 2);
    }
    return buffer;
}

function encodeWsTextFrame(text) {
    const payload = Buffer.from(text, 'utf8');
    const len = payload.length;
    let header;
    if (len < 126) {
        header = Buffer.from([0x81, len]);
    } else if (len < 65536) {
        header = Buffer.alloc(4);
        header[0] = 0x81;
        header[1] = 126;
        header.writeUInt16BE(len, 2);
    } else {
        header = Buffer.alloc(10);
        header[0] = 0x81;
        header[1] = 127;
        header.writeBigUInt64BE(BigInt(len), 2);
    }
    return Buffer.concat([header, payload]);
}

function encodeWsControlFrame(opcode, payload = Buffer.alloc(0)) {
    return Buffer.concat([Buffer.from([0x80 | opcode, payload.length]), payload]);
}

function parseStompFrame(raw) {
    const cleaned = raw.replace(/^\r?\n+/, '');
    if (!cleaned) return null;
    const sep = cleaned.indexOf('\n\n');
    const crlfSep = cleaned.indexOf('\r\n\r\n');
    let head;
    let body = '';
    if (crlfSep !== -1 && (sep === -1 || crlfSep < sep)) {
        head = cleaned.slice(0, crlfSep);
        body = cleaned.slice(crlfSep + 4);
    } else if (sep !== -1) {
        head = cleaned.slice(0, sep);
        body = cleaned.slice(sep + 2);
    } else {
        head = cleaned;
    }
    const lines = head.split(/\r?\n/);
    const command = lines.shift()?.trim();
    if (!command) return null;
    const headers = {};
    for (const line of lines) {
        const idx = line.indexOf(':');
        if (idx > 0) headers[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
    }
    return { command, headers, body };
}

function formatStompMessage(subscription, destination, payload) {
    const body = typeof payload === 'string' ? payload : JSON.stringify(payload);
    const id = `msg-${Date.now()}-${Math.random().toString(16).slice(2, 8)}`;
    return `MESSAGE\nsubscription:${subscription}\nmessage-id:${id}\ndestination:${destination}\ncontent-type:application/json\n\n${body}\0`;
}

export function createMockRoomPlugin() {
    const wav1 = synthesizeDemoWav(24, 110);
    const wav2 = synthesizeDemoWav(24, 130.81);
    const covers = {
        '/media/demo-cover-1.svg': makeCoverSvg('捕风捉影', '#1d2754', '#312e81', '#38bdf8'),
        '/media/demo-cover-2.svg': makeCoverSvg('SIGNAL', '#172554', '#4c1d95', '#f97316'),
        '/media/demo-cover-3.svg': makeCoverSvg('LAB 36Hz', '#111827', '#1f2937', '#f97316')
    };

    const defaultRoom = {
        id: 'bedside-demo',
        name: '横屏沉浸测试房',
        visibility: 'public',
        listed: true,
        hasPassword: false,
        onlineCount: 3,
        isOwner: true,
        defaultSummonCooldownHours: 0
    };

    let trackIndex = 0;
    let isPaused = false;
    let playMode = 'LIST_LOOP';
    let anchorPosMs = 6800; // Start near "Almost like a kink" so Bloom lyrics are immediately visible
    let anchorAt = Date.now();
    let likedUserIds = [];
    let likeMarkers = [];
    const onlineUsers = [
        { sessionId: 's-when', token: 'demo-when', name: 'when', isGuest: false },
        { sessionId: 's-nova', token: 'demo-nova', name: 'Nova', isGuest: false },
        { sessionId: 's-you', token: 'demo-you', name: 'Tester', isGuest: false }
    ];

    const sockets = new Set();

    const getLivePosition = () => {
        const track = DEMO_TRACKS[trackIndex];
        const dur = track.music.duration || 48000;
        if (isPaused) return anchorPosMs % dur;
        return (anchorPosMs + (Date.now() - anchorAt)) % dur;
    };

    const buildState = () => {
        const track = DEMO_TRACKS[trackIndex];
        const queue = DEMO_TRACKS.filter((_, i) => i !== trackIndex).map((item, idx) => ({
            queueId: `q-${item.music.id}-${idx}`,
            music: item.music,
            enqueuedBy: { token: item.enqueuedById, name: item.enqueuedByName },
            status: 'READY'
        }));
        return {
            nowPlaying: {
                music: track.music,
                enqueuedById: track.enqueuedById,
                enqueuedByName: track.enqueuedByName,
                currentPosition: getLivePosition(),
                likedUserIds: [...likedUserIds],
                likeMarkers: [...likeMarkers]
            },
            queue,
            isPaused,
            playMode,
            isShuffle: playMode === 'SHUFFLE',
            isFairShuffle: true,
            allowOfflineShuffle: false,
            isPauseLocked: false,
            isSkipLocked: false,
            isPlayModeLocked: false,
            isLoading: false,
            streamListenerCount: 3,
            isStreamEnabled: true,
            isVoteSkipEnabled: false,
            voteSkipThreshold: 0.5,
            voteSkipWaitTime: 15,
            currentVotes: 0,
            eligibleUsers: 3,
            playHistory: [],
            onlineUsers,
            config: {
                maxQueueSize: 1000,
                maxHistorySize: 50,
                maxUserSongs: 100,
                maxPlaylistImportSize: 100,
                maxChatHistorySize: 1000,
                minChatIntervalMs: 1000,
                maxChatMessageLength: 200,
                neteaseEnabled: true,
                bilibiliEnabled: true,
                soundcloudEnabled: true,
                ytmusicEnabled: true,
                voteSkipEnabled: false,
                voteSkipThreshold: 0.5,
                voteSkipWaitTime: 15
            }
        };
    };

    const sendToClient = (client, destination, payload) => {
        for (const [subId, dest] of client.subs.entries()) {
            if (dest === destination) {
                client.sendFrame(formatStompMessage(subId, destination, payload));
            }
        }
    };

    const broadcastTopic = (suffix, payload) => {
        for (const client of sockets) {
            for (const [subId, dest] of client.subs.entries()) {
                if (dest.endsWith(suffix)) {
                    client.sendFrame(formatStompMessage(subId, dest, payload));
                }
            }
        }
    };

    const ROOM_ID = 'bedside-demo';
    const broadcastState = () => {
        const payload = buildState();
        // 真实服务器推的是房间主题；前端订的正是它。只推 /state 会让控件按了没反应。
        broadcastTopic(`/topic/r/${ROOM_ID}/player/state`, payload);
        broadcastTopic('/state', payload);
    };

    const sendJson = (res, data, status = 200) => {
        res.statusCode = status;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.end(JSON.stringify(data));
    };

    return {
        name: 'mock-bedside-room',
        configResolved(config) {
            config.server.proxy = undefined;
        },
        configureServer(server) {
            server.middlewares.use((req, res, next) => {
                const url = new URL(req.url || '/', 'http://localhost');
                const path = url.pathname;

                if (covers[path]) {
                    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
                    res.end(covers[path]);
                    return;
                }
                if (path === '/media/demo-track-1.mp3') {
                    let stat = null;
                    if (USER_MP3_PATH) {
                        try {
                            stat = fs.statSync(USER_MP3_PATH);
                        } catch {
                            stat = null;
                        }
                    }
                    if (stat && stat.isFile()) {
                        res.setHeader('Content-Type', 'audio/mpeg');
                        res.setHeader('Accept-Ranges', 'bytes');
                        const range = req.headers.range;
                        if (range) {
                            const match = /bytes=(\d+)-(\d*)/.exec(range);
                            const start = match ? parseInt(match[1], 10) : 0;
                            const end = match && match[2] ? Math.min(stat.size - 1, parseInt(match[2], 10)) : stat.size - 1;
                            res.statusCode = 206;
                            res.setHeader('Content-Range', `bytes ${start}-${end}/${stat.size}`);
                            res.setHeader('Content-Length', end - start + 1);
                            fs.createReadStream(USER_MP3_PATH, { start, end }).pipe(res);
                        } else {
                            res.setHeader('Content-Length', stat.size);
                            fs.createReadStream(USER_MP3_PATH).pipe(res);
                        }
                        return;
                    }
                    // Fallback to synthesized WAV when the external MP3 is unavailable (e.g. sandbox tests)
                    res.setHeader('Content-Type', 'audio/wav');
                    res.setHeader('Accept-Ranges', 'bytes');
                    res.setHeader('Content-Length', wav1.length);
                    res.end(wav1);
                    return;
                }
                if (path === '/media/demo-track-1.wav' || path === '/media/demo-track-2.wav') {
                    const wav = path.endsWith('2.wav') ? wav2 : wav1;
                    res.setHeader('Content-Type', 'audio/wav');
                    res.setHeader('Accept-Ranges', 'bytes');
                    const range = req.headers.range;
                    if (range) {
                        const match = /bytes=(\d+)-(\d*)/.exec(range);
                        const start = match ? parseInt(match[1], 10) : 0;
                        const end = match && match[2] ? parseInt(match[2], 10) : wav.length - 1;
                        res.statusCode = 206;
                        res.setHeader('Content-Range', `bytes ${start}-${end}/${wav.length}`);
                        res.setHeader('Content-Length', end - start + 1);
                        res.end(wav.subarray(start, end + 1));
                    } else {
                        res.setHeader('Content-Length', wav.length);
                        res.end(wav);
                    }
                    return;
                }

                if (path === '/api/config') {
                    return sendJson(res, { authorName: 'ThorNex', backWords: 'MUSIC PARTY' });
                }
                if (path === '/api/rooms/mine' || path === '/api/rooms') {
                    return sendJson(res, [defaultRoom]);
                }
                if (/^\/api\/rooms\/[^/]+\/mail$/.test(path)) {
                    return sendJson(res, { enabled: false });
                }
                if (/^\/api\/rooms\/[^/]+$/.test(path)) {
                    const id = decodeURIComponent(path.split('/').pop() || 'bedside-demo');
                    return sendJson(res, { ...defaultRoom, id });
                }
                if (path.startsWith('/api/music/lyric/')) {
                    const songId = path.split('/').pop();
                    const found = DEMO_TRACKS.find(t => t.music.id === songId);
                    return sendJson(res, {
                        lrc: found?.lyric ?? TRACK_1_LRC,
                        tlyric: found?.tlyric ?? '',
                        yrc: found?.yrc ?? '',
                        ytlrc: found?.ytlrc ?? '',
                        ttml: ''
                    });
                }
                if (path === '/api/sources/health') {
                    return sendJson(res, { netease: true, bilibili: true, soundcloud: true, ytmusic: true });
                }
                if (path === '/api/search') {
                    return sendJson(res, DEMO_TRACKS.map(t => t.music));
                }

                next();
            });

            server.httpServer?.on('upgrade', (req, socket) => {
                const url = new URL(req.url || '/', 'http://localhost');
                if (url.pathname !== '/ws') return;

                const key = req.headers['sec-websocket-key'];
                if (!key) {
                    socket.destroy();
                    return;
                }

                const accept = crypto
                    .createHash('sha1')
                    .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
                    .digest('base64');

                const reqProtos = (req.headers['sec-websocket-protocol'] || '')
                    .split(',')
                    .map(p => p.trim())
                    .filter(Boolean);
                const protoHeader = reqProtos.length
                    ? `Sec-WebSocket-Protocol: ${reqProtos[0]}\r\n`
                    : '';

                socket.write(
                    'HTTP/1.1 101 Switching Protocols\r\n'
                    + 'Upgrade: websocket\r\n'
                    + 'Connection: Upgrade\r\n'
                    + `Sec-WebSocket-Accept: ${accept}\r\n`
                    + protoHeader
                    + '\r\n'
                );

                const client = {
                    socket,
                    subs: new Map(),
                    token: 'demo-you',
                    name: 'Tester',
                    sendFrame(text) {
                        if (!socket.destroyed && socket.writable) socket.write(encodeWsTextFrame(text));
                    }
                };
                sockets.add(client);

                let rxBuf = Buffer.alloc(0);
                let stompBuf = '';

                const handleStomp = (frame) => {
                    if (frame.command === 'CONNECT' || frame.command === 'STOMP') {
                        if (frame.headers['user-token']) client.token = frame.headers['user-token'];
                        if (frame.headers['user-name'] && frame.headers['user-name'] !== '游客') {
                            client.name = frame.headers['user-name'];
                        }
                        client.sendFrame('CONNECTED\nversion:1.2\nheart-beat:0,0\n\n\0');
                        return;
                    }
                    if (frame.command === 'SUBSCRIBE') {
                        const subId = frame.headers.id || 'sub-0';
                        const dest = frame.headers.destination || '';
                        client.subs.set(subId, dest);
                        if (dest === '/user/queue/me') {
                            sendToClient(client, dest, {
                                token: client.token,
                                sessionId: 's-you',
                                name: client.name,
                                isGuest: false
                            });
                        } else if (dest.endsWith('/state')) {
                            sendToClient(client, dest, buildState());
                        } else if (dest.endsWith('/users')) {
                            sendToClient(client, dest, onlineUsers);
                        }
                        return;
                    }
                    if (frame.command === 'SEND') {
                        const dest = frame.headers.destination || '';
                        let body = {};
                        try { body = frame.body ? JSON.parse(frame.body) : {}; } catch { /* ignore */ }

                        if ((dest === '/app/music/pause' || dest === '/app/control/toggle-pause')) {
                            anchorPosMs = getLivePosition();
                            anchorAt = Date.now();
                            isPaused = !isPaused;
                            broadcastState();
                        } else if ((dest === '/app/music/next' || dest === '/app/control/next')) {
                            trackIndex = (trackIndex + 1) % DEMO_TRACKS.length;
                            anchorPosMs = 0;
                            anchorAt = Date.now();
                            isPaused = false;
                            likedUserIds = [];
                            likeMarkers = [];
                            broadcastState();
                        } else if ((dest === '/app/music/like' || dest === '/app/control/like')) {
                            if (!likedUserIds.includes(client.token)) likedUserIds.push(client.token);
                            likeMarkers.push(getLivePosition());
                            broadcastTopic('/event', {
                                action: 'LIKE',
                                userId: client.token,
                                message: `${client.name} 点赞了`
                            });
                            broadcastState();
                        } else if ((dest === '/app/music/seek' || dest === '/app/control/seek')) {
                            anchorPosMs = Math.max(0, Number(body.positionMs) || 0);
                            anchorAt = Date.now();
                            broadcastState();
                        } else if ((dest === '/app/music/shuffle' || dest === '/app/control/toggle-shuffle')) {
                            const modes = ['SEQUENTIAL', 'SHUFFLE', 'REPEAT_ONE', 'LIST_LOOP'];
                            playMode = modes[(modes.indexOf(playMode) + 1) % modes.length];
                            broadcastState();
                        } else if ((dest === '/app/music/enqueue' || dest === '/app/enqueue')) {
                            sendToClient(client, '/user/queue/enqueue-result', {
                                requestId: body.requestId,
                                platform: body.platform,
                                musicId: body.musicId,
                                status: 'QUEUED',
                                message: '已加入测试队列'
                            });
                            broadcastState();
                        } else if (dest === '/app/chat/send' && body.content) {
                            broadcastTopic('/chat', {
                                id: `c-${Date.now()}`,
                                type: 'CHAT',
                                userId: client.token,
                                userName: client.name,
                                content: body.content,
                                timestamp: Date.now()
                            });
                        }
                    }
                };

                socket.on('data', (chunk) => {
                    rxBuf = Buffer.concat([rxBuf, chunk]);
                    while (rxBuf.length >= 2) {
                        const b0 = rxBuf[0];
                        const b1 = rxBuf[1];
                        const opcode = b0 & 0x0f;
                        const masked = Boolean(b1 & 0x80);
                        let len = b1 & 0x7f;
                        let offset = 2;

                        if (len === 126) {
                            if (rxBuf.length < 4) return;
                            len = rxBuf.readUInt16BE(2);
                            offset = 4;
                        } else if (len === 127) {
                            if (rxBuf.length < 10) return;
                            len = Number(rxBuf.readBigUInt64BE(2));
                            offset = 10;
                        }

                        const maskLen = masked ? 4 : 0;
                        if (rxBuf.length < offset + maskLen + len) return;

                        const payload = Buffer.alloc(len);
                        if (masked) {
                            const mask = rxBuf.subarray(offset, offset + 4);
                            const dataStart = offset + 4;
                            for (let i = 0; i < len; i++) {
                                payload[i] = rxBuf[dataStart + i] ^ mask[i % 4];
                            }
                        } else {
                            rxBuf.copy(payload, 0, offset, offset + len);
                        }
                        rxBuf = rxBuf.subarray(offset + maskLen + len);

                        if (opcode === 0x8) {
                            socket.write(encodeWsControlFrame(0x8));
                            socket.end();
                            return;
                        }
                        if (opcode === 0x9) {
                            socket.write(encodeWsControlFrame(0xa, payload));
                            continue;
                        }
                        if (opcode === 0x1 || opcode === 0x0) {
                            stompBuf += payload.toString('utf8');
                            let nulIdx;
                            while ((nulIdx = stompBuf.indexOf('\0')) !== -1) {
                                const rawFrame = stompBuf.slice(0, nulIdx);
                                stompBuf = stompBuf.slice(nulIdx + 1);
                                const parsed = parseStompFrame(rawFrame);
                                if (parsed) handleStomp(parsed);
                            }
                        }
                    }
                });

                const cleanup = () => sockets.delete(client);
                socket.on('close', cleanup);
                socket.on('error', cleanup);
            });
        }
    };
}

function getLanUrls(port) {
    const urls = [];
    const nets = os.networkInterfaces();
    for (const list of Object.values(nets)) {
        for (const info of list || []) {
            if (info.family === 'IPv4' && !info.internal) {
                urls.push(`http://${info.address}:${port}/`);
            }
        }
    }
    return urls;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url).toLowerCase() === process.argv[1].toLowerCase();
if (isMain) {
    process.chdir(WEB_ROOT);
    const port = Number(process.env.PORT || 5173);
    const server = await createServer({
        root: WEB_ROOT,
        plugins: [createMockRoomPlugin()],
        server: {
            host: '0.0.0.0',
            port,
            strictPort: false,
            proxy: {}
        }
    });
    await server.listen();
    const actualPort = server.httpServer.address().port;
    const mp3Ready = Boolean(USER_MP3_PATH && fs.existsSync(USER_MP3_PATH));
    console.log(`\n[Bedside Preview] Local:  http://localhost:${actualPort}/`);
    console.log(`[Bedside Preview] Direct: http://localhost:${actualPort}/?room=bedside-demo`);
    for (const lan of getLanUrls(actualPort)) {
        console.log(`[Bedside Preview] LAN:    ${lan}?room=bedside-demo`);
    }
    console.log(`[Bedside Preview] Audio:  ${mp3Ready ? USER_MP3_PATH : 'fallback synthesized WAV'}`);
    console.log('[Bedside Preview] Ready (default room: bedside-demo · 横屏沉浸测试房)\n');
}
