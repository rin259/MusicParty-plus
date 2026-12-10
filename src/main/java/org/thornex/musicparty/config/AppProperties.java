package org.thornex.musicparty.config;

import lombok.Data;
import lombok.EqualsAndHashCode;
import org.springframework.boot.context.properties.ConfigurationProperties;

@ConfigurationProperties(prefix = "app.music-api")
@Data
public class AppProperties {
    private NeteaseApiConfig  netease;
    private BilibiliApiConfig bilibili;
    private YtDlpSourceConfig soundcloud = new YtDlpSourceConfig();
    /** SoundCloud OAuth 2.1（注册应用的凭据；redirect_uri 必须与应用设置完全一致） */
    private SoundCloudOAuthConfig soundcloudOAuth = new SoundCloudOAuthConfig();
    private YtDlpSourceConfig ytmusic = new YtDlpSourceConfig();
    private String adminPassword;
    private String baseUrl;
    private String authorName = "ThorNex";
    private String backWords = "THORNEX";
    private String ffmpegPath = "ffmpeg"; // 默认使用环境变量中的 ffmpeg
    private YtDlpConfig ytDlp = new YtDlpConfig();

    // 新增配置项
    private QueueConfig queue = new QueueConfig();
    private PlayerConfig player = new PlayerConfig();
    private ChatConfig chat = new ChatConfig();
    private CacheConfig cache = new CacheConfig();
    private AuthConfig auth = new AuthConfig();
    private RoomsConfig rooms = new RoomsConfig();
    private PreparationConfig preparation = new PreparationConfig();
    private FontsConfig fonts = new FontsConfig();
    private LyricsConfig lyrics = new LyricsConfig();

    @Data
    public static class LyricsConfig {
        /** 每日缓存的 AMLL-TTML-DB 索引目录 */
        private String cacheDir = "data/lyric-catalogs";
        /** 是否启用 AMLL-TTML-DB 精修逐字歌词优先源 */
        private boolean amllEnabled = true;
        /** AMLL 索引刷新周期（小时），默认 24 小时 */
        private long refreshIntervalHours = 24;
        /** 定时检查间隔（毫秒） */
        private long refreshCheckMs = 3_600_000L;
        /** 启动后首次异步检查延迟（毫秒） */
        private long initialDelayMs = 5_000L;
        /** 上游拉取失败后的重试退避（分钟） */
        private long failureBackoffMinutes = 10;
        /** AMLL 索引主源 */
        private String amllIndexUrl = "https://raw.githubusercontent.com/amll-dev/amll-ttml-db/main/metadata/raw-lyrics-index.jsonl";
        /** AMLL 索引备用 CDN 源 */
        private String amllFallbackIndexUrl = "https://cdn.jsdelivr.net/gh/amll-dev/amll-ttml-db@main/metadata/raw-lyrics-index.jsonl";
        /** AMLL 网易云 TTML 模板 */
        private String amllNcmTtmlUrlTemplate = "https://raw.githubusercontent.com/amll-dev/amll-ttml-db/main/ncm-lyrics/{id}.ttml";
        /** AMLL 网易云 TTML 备用 CDN 模板 */
        private String amllNcmFallbackTtmlUrlTemplate = "https://cdn.jsdelivr.net/gh/amll-dev/amll-ttml-db@main/ncm-lyrics/{id}.ttml";
        /** 是否开启启动后自动拉取与每日定时刷新 */
        private boolean autoRefresh = true;
        /** 内存歌词缓存条目上限 */
        private int maxCachedTracks = 512;
        /** 非空歌词缓存有效期（分钟） */
        private long cacheTtlMinutes = 720;
        /** 空歌词负缓存有效期（分钟） */
        private long negativeCacheTtlMinutes = 2;
        /** 歌词预抓最大并发数 */
        private int prefetchConcurrency = 4;
    }

    @Data
    public static class FontsConfig {
        /** 每日缓存的在线字体列表文件目录（位于挂载的 data 目录，重启后无需重新拉上游） */
        private String cacheDir = "data/font-catalogs";
        /** 缓存刷新周期（小时），默认 24 小时 */
        private long refreshIntervalHours = 24;
        /** 定时检查间隔（毫秒），默认每小时检查一次是否达到 24 小时刷新周期 */
        private long refreshCheckMs = 3_600_000L;
        /** 启动后首次异步检查延迟（毫秒） */
        private long initialDelayMs = 5_000L;
        /** 上游拉取失败后的重试退避（分钟） */
        private long failureBackoffMinutes = 10;
        /** Google Fonts / fonts.loli.net 字体列表数据源（主源：Fontsource 开源 API） */
        private String loliCatalogUrl = "https://api.fontsource.org/v1/fonts";
        /** Google Fonts 目录备用源 */
        private String loliFallbackCatalogUrl = "https://fonts.google.com/metadata/fonts";
        /** 返回给浏览器的 fonts.loli.net CSS2 基址 */
        private String loliCssBaseUrl = "https://fonts.loli.net/css2";
        /** ZeoSeven Fonts OpenData 全量索引 URL */
        private String zeosevenCatalogUrl = "https://fontsapi.zeoseven.com/opendata/all";
        /** 返回给浏览器的 ZeoSeven Fonts CDN 基址 */
        private String zeosevenCdnBaseUrl = "https://fontsapi.zeoseven.com";
        /** 是否开启启动后自动拉取与每日定时刷新 */
        private boolean autoRefresh = true;
    }

    @Data
    public static class PreparationConfig {
        private int concurrency = 4;
        private int perSourceConcurrency = 2;
        private int ytDlpConcurrency = 2;
        private int maxPending = 512;
        private int metadataConcurrency = 8;
        private int windowSize = 12;
        private int perUserWindow = 2;
        private long resolveTimeoutSeconds = 35;
        private long transferTimeoutSeconds = 25;
        private long taskTimeoutSeconds = 240;
        private long broadcastIntervalMs = 200;
        /**
         * 直链源（网易云 / B 站）每次释放下载槽后的同源间隔。
         * 旧实现串行且固定 3s，批量导入时同源后一首白白等 3s；现在由
         * per-source 并发闸门控速，只需一个很短的礼貌间隔，避免同源瞬间连发。
         */
        private long directSourceCooldownMs = 1200;
        /**
         * 直链源传输超时后，下一次重试从已落盘的字节处续传（HTTP Range），而不是整首重下。
         *
         * <p>网易云 CDN 节点对同一对象的速度能在 0.15s 与 30s+ 之间摆几个数量级，45s 总预算
         * 会因此误杀本可在几秒内完成的下载；而降音质会把「这首能放」换成「这首变小」。
         * 续传让重试承接已有进度：一段一段凑齐完整文件，成品仍是首选音质。
         */
        private boolean resumePartialTransfers = true;
    }

    @Data
    public static class RoomsConfig {
        /** 同时存在的房间上限（含默认房） */
        private int maxRooms = 50;
        /** 单个设备最多创建多少个房间 */
        private int maxRoomsPerDevice = 5;
        /** 无人在线多久后卸载运行时（元数据与快照保留） */
        private int idleUnloadMinutes = 30;
        /** 房间码长度 */
        private int codeLength = 8;
        /** 同一房间两次邮件召唤之间的间隔；0 表示不限间隔。 */
        private int summonCooldownHours = 6;
    }

    @Data
    public static class QueueConfig {
        private int maxSize = 1000;
        private int historySize = 50;
        private int maxUserSongs = 100;
        private String persistenceFile = "data/queue-data.json";
        private long persistenceIntervalMs = 60000; // Default save every 1 minute
    }

    @Data
    public static class PlayerConfig {
        private int maxPlaylistImportSize = 100;
        private boolean voteSkipEnabled = false;
        private double voteSkipThreshold = 0.5;
        private int voteSkipWaitTime = 15;
    }

    @Data
    public static class ChatConfig {
        private int maxHistorySize = 1000;
        private long minIntervalMs = 1000;
        private int maxMessageLength = 200;
    }

    @Data
    public static class CacheConfig {
        private org.springframework.util.unit.DataSize maxSize = org.springframework.util.unit.DataSize.ofGigabytes(1);
    }

    @Data
    public static class AuthConfig {
        private boolean rateLimitEnabled = true;
        private int maxAttempts = 5;
        private int windowSeconds = 60;
        private int blockDurationSeconds = 300;
    }

    @Data
    public static class YtDlpConfig {
        private boolean enabled = true;
        private String path = "yt-dlp";
        private long timeoutSeconds = 45;
        private long downloadTimeoutSeconds = 180;
        /**
         * HLS 分片并发数。SoundCloud 的 bestaudio 是 m3u8（96k aac），默认单分片串行下载。
         * 实测：1 路 ~20s，4 路 ~8s，8 路 ~7s 但批量时约 1/5 的歌会被 CDN 限流卡 25~37s。
         * 批量导入要的是稳定吞吐，默认 4 路（20 首连续下载 0 次超 15s）。
         */
        private int downloadConcurrency = 4;
        /** 下载队列任务之间的冷却；过大会让批量导入整体变慢，过小可能触发上游限流。 */
        private long downloadCooldownMs = 1000;
        /**
         * YouTube 的 Netscape 格式 cookies 文件。YouTube 对机房 IP 常返回
         * "Sign in to confirm you're not a bot"，缺少 cookies 时取流必然失败。
         * 留空则读 data/yt-cookies.txt（容器内即 /app/data/yt-cookies.txt）。
         */
        private String cookiesFile = "";
        /**
         * YouTube 的签名/n-challenge 需要 JavaScript 运行时（yt-dlp EJS）。
         * 镜像内置 bun；显式传入，避免依赖 PATH 探测。
         */
        private String jsRuntime = "bun:/usr/local/bin/bun";
        /**
         * YouTube 会話的 cookie 每次應答都會輪換（__Secure-*PSIDTS）。同一會話被多個
         * yt-dlp 進程並發使用時，各路各自拿到不同的輪換值，Google 會把無法對齊的
         * token 鏈視為盜用並強制登出。故 YouTube 的 yt-dlp 調用默認串行化（1 路）。
         */
        private int youtubeConcurrency = 1;
        /**
         * YouTube 取流用的 player client。機房 IP 上預設的 web client 對媒體請求回
         * 403（GVS 需要 PO Token），而 web_safari 走 HLS、目前不需要 GVS PO Token，
         * 實測可正常下載。留空則沿用 yt-dlp 預設。
         */
        private String youtubePlayerClient = "web_safari";
        /**
         * YouTube 無法提供純音頻流時的兜底格式。web_safari 只有帶畫面的 m3u8，
         * 故取最低清晰度再抽成 m4a，避免為一首歌下載數十 MB。
         */
        private String youtubeFallbackFormat = "best[height<=360]";
    }

    @Data
    public static class SoundCloudOAuthConfig {
        private String clientId = "";
        private String clientSecret = "";
        private String redirectUri = "";
        /** API 基址；测试时指向本地假服务 */
        private String apiBase = "https://api.soundcloud.com";
    }

    @Data
    public static class YtDlpSourceConfig {
        private boolean enabled = true;
        private int searchLimit = 30;
        /** How many results the yt-dlp fallback pulls in one batch so paging can continue. */
        private int fetchLimit = 100;
    }

    @Data
    public static class ApiConfig {
        private String baseUrl;
    }

    @EqualsAndHashCode(callSuper = true)
    @Data
    public static class BilibiliApiConfig extends ApiConfig {
        private String sessdata;
        private boolean enabled = true;
    }

    @EqualsAndHashCode(callSuper = true)
    @Data
    public static class NeteaseApiConfig extends ApiConfig {
        private String cookie;
        private String quality = "exhigh"; // 默认音质：极高 (exhigh)
        private boolean enabled = true;
        /**
         * 取流地址解析的总预算（含重试与降档）。上游整段不回包时，
         * 解析不能占着串行下载队列超过这个时间。
         */
        private long resolveTimeoutSeconds = 30;
    }
}
