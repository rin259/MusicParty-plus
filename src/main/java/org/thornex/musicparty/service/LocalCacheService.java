package org.thornex.musicparty.service;

import jakarta.annotation.PostConstruct;
import jakarta.annotation.PreDestroy;
import lombok.Data;
import lombok.extern.slf4j.Slf4j;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.core.io.buffer.DataBuffer;
import org.springframework.core.io.buffer.DataBufferUtils;
import org.springframework.http.HttpHeaders;
import org.springframework.stereotype.Service;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.web.reactive.function.client.WebClient;
import org.springframework.web.reactive.function.client.WebClientRequestException;
import org.springframework.web.reactive.function.client.WebClientResponseException;
import org.thornex.musicparty.config.LocalResourceConfig;
import org.thornex.musicparty.config.AppProperties;
import org.thornex.musicparty.enums.CacheStatus;
import org.thornex.musicparty.event.DownloadStatusEvent;
import reactor.core.publisher.Flux;
import reactor.core.publisher.Mono;
import reactor.core.scheduler.Schedulers;

import java.io.File;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.channels.AsynchronousFileChannel;
import java.nio.file.StandardOpenOption;
import java.nio.file.StandardCopyOption;
import java.time.Duration;
import java.util.Comparator;
import java.util.Map;
import java.util.List;
import java.util.Collection;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;

@Service
@Slf4j
public class LocalCacheService {

    private final WebClient webClient;
    /**
     * 任务间隔冷却。原来固定 3s，100 首批量导入光等待就 5 分钟。
     * yt-dlp 源（SoundCloud / YouTube Music）默认 1s（可配）；直链源（网易云 / B 站）
     * 仍保留原来的 3s，避免改动它们既有的防风控节奏。
     */
    private final long downloadCooldownMs;
    private final long directSourceCooldownMs;
    /**
     * 音频流的单次读间隔上限。CDN 节点挂掉时表现为「连着但不再给数据」，
     * 原来给 3 分钟，等于让队列干等 3 分钟；30s 足以覆盖正常的慢速读，
     * 超时后交给 retryWhen 重新取一个新鲜签名地址。
     */
    private static final Duration TRANSFER_IDLE_TIMEOUT = Duration.ofSeconds(30);

    /** 续传进展顺利时的重试上限；普通的「换个地址再来」仍是 2 次。 */
    private static final int RESUME_RETRY_LIMIT = 6;

    // 内存中维护缓存文件的元数据
    private final Map<String, CacheEntry> cacheIndex = new ConcurrentHashMap<>();
    private final AtomicLong currentTotalSize = new AtomicLong(0);
    private final ApplicationEventPublisher eventPublisher;
    private final AppProperties appProperties;
    private final YtDlpResolver ytDlpResolver;
    private Path cacheDirectory = Path.of(LocalResourceConfig.CACHE_DIR);
    private final PreparationScheduler<DownloadTask> scheduler;
    private final MetadataLookup metadataLookup;
    private final Object admissionLock = new Object();
    private final Map<String, Thread> activeWorkers = new ConcurrentHashMap<>();
    private final AtomicLong completedTasks = new AtomicLong(), failedTasks = new AtomicLong();
    private final AtomicLong cacheHits = new AtomicLong(), mergedTasks = new AtomicLong();
    private final AtomicLong totalWaitMillis = new AtomicLong(), totalWorkMillis = new AtomicLong();
    private volatile boolean running = true;
    private Thread downloadWorker;

    /**
     * 下载队列的优先级。批量导入 / 恢复队列的预取不能把用户刚点的歌堵在最后：
     * 串行队列下，OBS/歌单预取 100 首会让单曲等上几十分钟。
     */
    public enum DownloadPriority {
        URGENT(0), NORMAL(1), BACKGROUND(2);

        final int rank;
        DownloadPriority(int rank) { this.rank = rank; }
    }

    private record DownloadTask(String musicId, Mono<DownloadSource> sourceProvider) {}
    private record StagedDownload(Path path, String fileName) {}

    public record DownloadSource(String url, Map<String, String> headers, String extension, boolean useYtDlp) {
        public DownloadSource(String url, Map<String, String> headers, String extension) {
            this(url, headers, extension, false);
        }

        public static DownloadSource ytDlp(String sourceUrl) {
            return new DownloadSource(sourceUrl, Map.of(), "", true);
        }
    }

    @Autowired
    public LocalCacheService(WebClient webClient, ApplicationEventPublisher eventPublisher, AppProperties appProperties,
                             YtDlpResolver ytDlpResolver) {
        this.webClient = webClient;
        this.eventPublisher = eventPublisher;
        this.appProperties = appProperties;
        this.ytDlpResolver = ytDlpResolver;
        this.downloadCooldownMs = Math.max(0L, appProperties.getYtDlp().getDownloadCooldownMs());
        this.directSourceCooldownMs = Math.max(0L, appProperties.getPreparation().getDirectSourceCooldownMs());
        AppProperties.PreparationConfig config = appProperties.getPreparation();
        this.scheduler = new PreparationScheduler<>(config.getConcurrency(), config.getPerSourceConcurrency(),
                config.getYtDlpConcurrency(), config.getMaxPending(), System::currentTimeMillis);
        this.metadataLookup = new MetadataLookup(config.getMetadataConcurrency());
    }

    // Isolated filesystem for integration tests; production keeps its existing cache directory.
    LocalCacheService(WebClient client, ApplicationEventPublisher publisher, AppProperties properties,
                      YtDlpResolver resolver, Path directory) {
        this(client, publisher, properties, resolver);
        this.cacheDirectory = directory;
    }
    public java.util.Set<String> interestedRooms(String id) { return scheduler.interestedRooms(id); }

    public Mono<org.thornex.musicparty.dto.Music> lookupMetadata(
            org.thornex.musicparty.service.api.IMusicApiService api, String id) {
        return metadataLookup.get(api, id);
    }

    public record PreparationRequest(String id, String user, DownloadPriority priority, Runnable submit) {}

    /** Replace demand, cancel waiting orphans, then admit only selected window entries. */
    public void updatePreparationWindow(String room, Collection<PreparationRequest> requests) {
        synchronized (admissionLock) {
            List<String> removed = scheduler.replace(room, requests.stream()
                    .map(r -> new PreparationScheduler.Demand(r.id(), room, r.user(), r.priority())).toList());
            for (String id : removed) {
                CacheEntry entry = cacheIndex.get(id);
                if (entry != null && entry.getStatus() == CacheStatus.PENDING) cacheIndex.remove(id, entry);
            }
            // Admission callbacks only create cold providers, never fetch upstream.
            for (PreparationRequest request : requests) {
                CacheStatus status = getStatus(request.id());
                if (status == null) {
                    try { request.submit().run(); }
                    catch (RuntimeException error) { log.warn("Could not admit {}: {}", request.id(), error.toString()); }
                }
            }
        }
    }

    public record TaskTiming(String id, CacheStatus status, String phase, long queuedMs, long resolveMs,
                             long transferMs, String lastError) {}
    public record PreparationStats(int waiting, int active, long completed, long failed,
                                   long cacheHits, long merged, long totalWaitMs, long totalWorkMs,
                                   Map<String, Integer> activeBySource, List<TaskTiming> recentTasks,
                                   int waitingForLane, int retryBackoff, int sourceCooldown,
                                   long admissionDeferrals) {}
    private final AtomicLong admissionDeferrals = new AtomicLong();
    public PreparationStats preparationStats() {
        var counts = scheduler.snapshot();
        return new PreparationStats(counts.waiting(), counts.active(), completedTasks.get(), failedTasks.get(),
                cacheHits.get(), mergedTasks.get(), totalWaitMillis.get(), totalWorkMillis.get(), counts.activeBySource(),
                cacheIndex.values().stream().sorted(Comparator.comparingLong(CacheEntry::getLastAccessTime).reversed())
                        .limit(64).map(e -> new TaskTiming(e.getId(), e.getStatus(), e.getPhase(),
                                e.getQueuedMillis(), e.getResolveMillis(), e.getTransferMillis(), e.getLastError())).toList(),
                counts.waiting() - counts.retryBackoff() - counts.sourceCooldown(), counts.retryBackoff(), counts.sourceCooldown(),
                admissionDeferrals.get());
    }
    public void promoteDownload(String id, DownloadPriority priority) {
        synchronized (admissionLock) {
            if (scheduler.contains(id)) scheduler.submit(id, null, priority);
        }
    }

    @Data
    public static class CacheEntry {
        private String id;
        private String fileName;
        private volatile CacheStatus status;
        private long size;
        private long lastAccessTime;
        private String originalUrl; // 用于重试或记录
        private volatile String phase = "waiting";
        private volatile long queuedMillis;
        private volatile long resolveMillis;
        private volatile long transferMillis;
        private volatile int retryCount;
        private volatile long startedAtNanos;
        private volatile String lastError;
        /** 上次尝试中断时已落盘的临时文件；重试据此续传，成功后清空。 */
        private volatile Path resumeFile;
        /** 续传区间起点，等于 resumeFile 的长度。 */
        private volatile long resumeOffset;
        /** 该曲目的总字节数；Range 响应拿不到或前后不一致时为空，表示不续传。 */
        private volatile long expectedSize;
        private volatile String resumeUrl;
        /** 是否出现过「续传又有新进展」，用来决定还值不值得再试。 */
        private final java.util.concurrent.atomic.AtomicBoolean resumeProgress =
                new java.util.concurrent.atomic.AtomicBoolean();
        /** 最近一轮的平均速率（字节/秒），用于判断「有进展但慢到永远下不完」。 */
        private volatile long lastRateBytesPerSec;

        void markResumeProgress() { resumeProgress.set(true); }
        boolean hasResumeProgress() { return resumeProgress.get(); }
        void setLastRateBytesPerSec(long rate) { this.lastRateBytesPerSec = Math.max(0, rate); }
        long getLastRateBytesPerSec() { return lastRateBytesPerSec; }
    }

    @PostConstruct
    public void init() {
        // 初始化时扫描目录，重建索引和计算大小
        File dir = cacheDirectory.toFile();
        if (!dir.exists()) dir.mkdirs();

        File[] files = dir.listFiles();
        if (files != null) {
            for (File f : files) {
                if (!f.isFile()) {
                    continue;
                }
                if (f.getName().endsWith(".part")) {
                    try {
                        Files.deleteIfExists(f.toPath());
                    } catch (IOException e) {
                        log.warn("Failed to clean partial cache file {}", f, e);
                    }
                    continue;
                }
                String id = f.getName().split("\\.")[0]; // 假设文件名是 id.mp3
                CacheEntry entry = new CacheEntry();
                entry.setId(id);
                entry.setFileName(f.getName());
                entry.setStatus(CacheStatus.COMPLETED);
                entry.setPhase("ready");
                entry.setSize(f.length());
                entry.setLastAccessTime(System.currentTimeMillis());

                cacheIndex.put(id, entry);
                currentTotalSize.addAndGet(f.length());
            }
        }
        log.info("LocalCacheService initialized. Current cache size: {} bytes", currentTotalSize.get());

        this.downloadWorker = Thread.ofVirtual().name("download-worker").start(this::drainDownloadQueue);
    }

    @PreDestroy
    public void cleanup() {
        List<Thread> workers;
        synchronized (admissionLock) {
            running = false;
            if (downloadWorker != null) downloadWorker.interrupt();
            workers = List.copyOf(activeWorkers.values());
        }
        workers.forEach(Thread::interrupt);
        for (Thread worker : workers) {
            try { worker.join(2000); } catch (InterruptedException e) { Thread.currentThread().interrupt(); break; }
        }
        metadataLookup.close();
    }

    private void drainDownloadQueue() {
        log.info("Download dispatcher started (bounded, source-isolated fair queue)");
        while (running) {
            synchronized (admissionLock) {
                if (!running) break;
                var dispatch = scheduler.poll();
                if (dispatch != null) {
                    DownloadTask task = dispatch.payload();
                    CacheEntry entry = cacheIndex.get(task.musicId());
                    entry.setQueuedMillis(entry.getQueuedMillis() + dispatch.queuedMillis());
                    totalWaitMillis.addAndGet(dispatch.queuedMillis());
                    Thread worker = Thread.ofVirtual().name("prepare-" + task.musicId())
                            .unstarted(() -> runAttempt(task, entry));
                    activeWorkers.put(task.musicId(), worker);
                    worker.start();
                    continue;
                }
            }
            try { Thread.sleep(25); }
            catch (InterruptedException e) { Thread.currentThread().interrupt(); break; }
        }
        log.info("Download dispatcher stopped");
    }

    private long taskBudgetMillis() {
        return Duration.ofSeconds(Math.max(1, appProperties.getPreparation().getTaskTimeoutSeconds())).toMillis();
    }

    private void runAttempt(DownloadTask task, CacheEntry entry) {
        String id = task.musicId();
        long start = System.nanoTime();
        if (entry.getStartedAtNanos() == 0) entry.setStartedAtNanos(start);
        Throwable failure = null;
        Path partial = null;
        try {
            var remaining = taskBudgetMillis() - elapsedMillis(entry.getStartedAtNanos());
            if (remaining <= 0) throw new TimeoutException("Preparation retry budget exhausted");
            partial = Files.createTempFile(cacheDirectory, "prepare-", ".part");
            var staged = processTask(task, entry, partial, remaining).block();
            if (staged == null) throw new IllegalStateException("Preparation returned no media file");
            completeDownload(id, entry, staged.path(), cacheDirectory.resolve(staged.fileName()), staged.fileName());
        } catch (Exception | Error error) {
            failure = error;
            if (error instanceof Error fatal) throw fatal;
        } finally {
            // partial 可能正是本轮留存下来的断点文件（首次尝试时两者是同一个），
            // 那就别删；否则重试只能在空文件上续传。
            if (partial != null && !partial.equals(entry.getResumeFile())) {
                try { Files.deleteIfExists(partial); }
                catch (IOException error) { log.warn("Failed to clean partial cache file {}", partial, error); }
            }
            totalWorkMillis.addAndGet(elapsedMillis(start));
            boolean deferred = finishAttempt(id, entry, failure);
            // 重试会复用同一个临时文件续传，所以断点必须等到「确定不重试」之后才丢。
            if (!deferred && entry.getResumeFile() != null) {
                deleteQuietly(entry.getResumeFile());
                entry.setResumeFile(null);
                entry.setResumeOffset(0);
            }
            if (failure != null && running) {
                if (deferred) log.info("Preparation deferred: {} (retry {})", id, entry.getRetryCount());
                else log.warn("Preparation failed for {}: {}", id, failure.toString());
                String reason = failure.toString();
                if (reason.contains("登录校验") || reason.contains("Sign in to confirm")) {
                    eventPublisher.publishEvent(new YoutubeAuthExpiredEvent(reason));
                }
                eventPublisher.publishEvent(new DownloadStatusEvent(this, id));
            }
        }
    }

    private boolean finishAttempt(String id, CacheEntry entry, Throwable failure) {
        synchronized (admissionLock) {
            activeWorkers.remove(id, Thread.currentThread());
            // Release the scheduler job and its worker registration atomically with respect
            // to same-ID admission, dispatcher selection and room-window cancellation.
            long cooldown = cooldownFor(id);
            if (failure != null && entry.getStatus() != CacheStatus.COMPLETED) {
                long delay = retryDelay(failure, entry.getRetryCount());
                if (isRateLimit(failure)) scheduler.penalize(id, delay);
                if (running && entry.getRetryCount() < retryLimit(entry) && isRetryableDownloadFailure(failure)
                        && elapsedMillis(entry.getStartedAtNanos()) + delay < taskBudgetMillis()
                        && scheduler.defer(id, delay, cooldown)) {
                    entry.setRetryCount(entry.getRetryCount() + 1);
                    entry.setPhase("retry-wait");
                    entry.setStatus(CacheStatus.PENDING);
                    return true;
                }
                entry.setPhase("failed");
                entry.setStatus(CacheStatus.FAILED);
                entry.setLastError(briefFailure(failure));
                failedTasks.incrementAndGet();
            }
            scheduler.complete(id, cooldown);
            return false;
        }
    }

    /**
     * 提交下载任务
     * @param musicId 音乐ID（作为文件名）
     * @param urlProvider 提供下载链接的 Mono（因为链接可能是动态获取的）
     * @param headers 下载需要的请求头（Referer, Cookie等）
     * @param extension 文件扩展名 (如 .m4a, .mp3)
     */
    public void submitDownload(String musicId, Mono<String> urlProvider, Map<String, String> headers, String extension) {
        submitDownload(musicId, urlProvider, headers, extension, DownloadPriority.NORMAL);
    }

    public void submitDownload(String musicId, Mono<String> urlProvider, Map<String, String> headers,
                               String extension, DownloadPriority priority) {
        submitDownload(musicId, urlProvider.map(url -> new DownloadSource(url, headers, extension)), priority);
    }

    public void submitDownload(String musicId, Mono<DownloadSource> sourceProvider) {
        submitDownload(musicId, sourceProvider, DownloadPriority.NORMAL);
    }

    public void submitDownload(String musicId, Mono<DownloadSource> sourceProvider, DownloadPriority priority) {
        synchronized (admissionLock) {
            if (!running) return;
            CacheEntry existing = cacheIndex.get(musicId);
            if (existing != null && existing.getStatus() == CacheStatus.COMPLETED) {
                cacheHits.incrementAndGet(); touch(musicId); return;
            }
            DownloadPriority safePriority = priority == null ? DownloadPriority.NORMAL : priority;
            if (scheduler.contains(musicId)) {
                scheduler.submit(musicId, null, safePriority); // atomic merge / priority promotion
                mergedTasks.incrementAndGet(); return;
            }
            CacheEntry entry = new CacheEntry();
            entry.setId(musicId); entry.setStatus(CacheStatus.PENDING);
            entry.setLastAccessTime(System.currentTimeMillis());
            cacheIndex.put(musicId, entry);
            DownloadTask task = new DownloadTask(musicId, sourceProvider);
            if (!scheduler.submit(musicId, task, safePriority)) {
                cacheIndex.remove(musicId, entry);
                admissionDeferrals.incrementAndGet();
                log.debug("Preparation queue is full, deferring {}", musicId);
                return; // window reconciliation retries admission; not a permanent media failure
            }
        }
        eventPublisher.publishEvent(new DownloadStatusEvent(this, musicId));
        log.info("Download enqueued: {} ({})", musicId, priority);
    }

    private long cooldownFor(String musicId) {
        boolean ytDlpSource = musicId.startsWith("soundcloud_") || musicId.startsWith("ytmusic_");
        return ytDlpSource ? downloadCooldownMs : directSourceCooldownMs;
    }

    private Mono<StagedDownload> processTask(DownloadTask task, CacheEntry entry, Path partial, long remaining) {
        String musicId = task.musicId();
        entry.setPhase("resolve-source");
        entry.setResolveMillis(0);
        entry.setTransferMillis(0);
        entry.setStatus(CacheStatus.DOWNLOADING);
        eventPublisher.publishEvent(new DownloadStatusEvent(this, musicId));
        log.info("Processing download: {}", musicId);

        // 卡住时要能一眼看出卡在「解析地址」还是「传输字节」，
        // 否则日志里只有 Processing / failed 两行，无法定位。
        long startedAt = System.nanoTime();
        AtomicReference<String> phase = new AtomicReference<>("resolve-source");
        AtomicLong phaseAt = new AtomicLong(startedAt);

        return Mono.defer(task::sourceProvider)
                .switchIfEmpty(Mono.error(new IllegalStateException("Source provider returned no audio source")))
                .timeout(Duration.ofSeconds(Math.max(1, appProperties.getPreparation().getResolveTimeoutSeconds())))
                .flatMap(source -> {
                    entry.setResolveMillis(elapsedMillis(phaseAt.get()));
                    phaseAt.set(System.nanoTime());
                    entry.setOriginalUrl(source.url());
                    if (source.useYtDlp()) {
                        phase.set("yt-dlp");
                        entry.setPhase("yt-dlp");
                        return downloadWithYtDlp(musicId, source.url());
                    }
                    phase.set("transfer");
                    entry.setPhase("transfer");

                    String fileName = musicId + source.extension();
                    // 计数已收到的字节，超时时能区分「完全没回包」和「慢慢在传但超预算」，
                    // 否则日志里只剩一句 Reactor 内部堆栈，无从判断该改网络还是改预算。
                    java.util.concurrent.atomic.AtomicLong received = new java.util.concurrent.atomic.AtomicLong();
                    long transferBudgetSeconds = Math.max(1, appProperties.getPreparation().getTransferTimeoutSeconds());
                    long transferBudgetMillis = Math.max(2_000L, Math.min(
                            transferBudgetSeconds * 1000L,
                            remaining - 2_000L));

                    // 上一次尝试中断在本曲、且已有落盘字节：从断点续传，不要整首重下。
                    Path resumeFrom = resumablePartial(entry, source.url());
                    long offset = resumeFrom == null ? 0L : entry.getResumeOffset();
                    Path target = resumeFrom == null ? partial : resumeFrom;
                    if (resumeFrom != null) {
                        // 本次新建的临时文件用不上，留着只会占空间。
                        deleteQuietly(partial);
                        entry.setPhase("transfer (resumed at " + offset + ")");
                        log.info("Resuming {} at {} bytes", musicId, offset);
                    }
                    long resumeOffset = offset;
                    entry.setResumeUrl(source.url());

                    return webClient.get()
                            .uri(source.url())
                            .headers(httpHeaders -> {
                                source.headers().forEach(httpHeaders::add);
                                if (resumeOffset > 0) {
                                    httpHeaders.set(HttpHeaders.RANGE, "bytes=" + resumeOffset + "-");
                                }
                            })
                            // exchangeToMono 不抢先消费 body：状态码与响应头要先看
                            // （对端认不认 Range、总长度多少），但缓冲一旦被别人订阅就会被丢掉，
                            // 那样续传会写出错位的文件。
                            .exchangeToMono(response -> {
                                int status = response.statusCode().value();
                                if (status >= 400) {
                                    // 不检查状态码会把 404 的错误页当成音频写进缓存，
                                    // 播出来是一段噪声，而且长度核对也可能碰巧通过。
                                    return response.bodyToMono(String.class)
                                            .defaultIfEmpty("")
                                            .flatMap(body -> Mono.error(new IllegalStateException(
                                                    "音频源返回 " + status + "：" + body.trim().substring(
                                                            0, Math.min(120, body.trim().length())))));
                                }
                                long start = resumeStart(response.headers().asHttpHeaders(),
                                        status, resumeOffset);
                                entry.setExpectedSize(declaredTotal(response.headers().asHttpHeaders(), start));
                                return response.bodyToFlux(DataBuffer.class)
                                        // 超时/取消时还在管道里的 buffer 不会被消费，必须显式释放，
                                        // 否则 Netty 会在 GC 时报 ByteBuf.release() 泄漏。
                                        .doOnDiscard(DataBuffer.class, DataBufferUtils::release)
                                        .doOnNext(buffer -> received.addAndGet(buffer.readableByteCount()))
                                        .timeout(TRANSFER_IDLE_TIMEOUT)
                                        // Spring 的 write(Path, OpenOption...) 不认 APPEND（只会报
                                        // "APPEND not allowed"），所以改用能显式给起始位置的 channel 重载。
                                        .as(data -> writeAt(data, target, start))
                                        // 传输预算取「单轮预算」和「本任务剩余时间」的较小者。
                                        // 外层那个总截止是取消而不是错误，一旦它先触发，
                                        // onErrorResume 不会跑、断点也就存不下来（续传形同虚设）。
                                        // 这里留 2 秒余量，确保内层先到、能走到保存断点那一步。
                                        .timeout(Duration.ofMillis(transferBudgetMillis))
                                        // 先钉住长度：整条管线的 onErrorResume 也会看到这里的失败，
                                        // 用一个标记把「太慢」与「接错了」分开。
                                        .then(assertWholeFile(target, entry.getExpectedSize(), received.get()))
                                        .onErrorMap(TimeoutException.class, error -> new TransferTooSlowException(
                                                "音频传输超时（已接收 " + received.get() + " 字节，预算 "
                                                        + (transferBudgetMillis / 1000) + "s）", error))
                                        .thenReturn(new StagedDownload(target, fileName));
                            })
                            .subscribeOn(Schedulers.boundedElastic())
                            // 断线/超时并不代表白干：把已落盘的字节留给下一次尝试续传；
                            // 如果它已经完整却没通过长度核对，就丢掉断点，下一趟整份重来。
                            .onErrorResume(error -> {
                                if (error instanceof TransferTooSlowException) {
                                    // 续传若比上次更长，说明这条路走通了，值得多给几次机会。
                                    if (stashPartial(entry, target) != null && resumeOffset > 0) entry.markResumeProgress();
                                    long elapsedMs = Math.max(1, elapsedMillis(phaseAt.get()));
                                    entry.setLastRateBytesPerSec(received.get() * 1000L / elapsedMs);
                                    return Mono.error(error);
                                }
                                Path stashed = stashPartial(entry, target);
                                if (stashed != null && entry.getExpectedSize() > 0) {
                                    try {
                                        if (Files.size(stashed) >= entry.getExpectedSize()) {
                                            deleteQuietly(stashed);
                                            entry.setResumeFile(null);
                                            entry.setResumeOffset(0);
                                        }
                                    } catch (IOException ignored) { /* 留着也无妨，下趟会因长度不符丢弃 */ }
                                }
                                return Mono.error(error);
                            });
                })
                // Deadline includes every attempt plus time spent in deferred backoff.
                .timeout(Duration.ofMillis(remaining))
                .doOnError(error -> {
                    if ("resolve-source".equals(phase.get())) entry.setResolveMillis(elapsedMillis(startedAt));
                    else entry.setTransferMillis(elapsedMillis(phaseAt.get()));
                    log.debug("Preparation attempt failed for {} (phase={}, {}ms): {}", musicId,
                            phase.get(), elapsedMillis(startedAt), error.toString());
                })
                .doOnNext(staged -> entry.setTransferMillis(elapsedMillis(phaseAt.get())));
    }

    /**
     * 可续传的临时文件；条件不满足时返回 null，调用方回落到从头下载。
     * 同一 URL、有落盘字节、扩展名一致才续传——换了签名地址或换了音质都可能不是同一份数据。
     */
    private Path resumablePartial(CacheEntry entry, String url) {
        if (!appProperties.getPreparation().isResumePartialTransfers()) return null;
        Path file = entry.getResumeFile();
        if (file == null || entry.getResumeOffset() <= 0) return null;
        // 网易云的签名地址带 14 位时间戳前缀，重试时会变；按裸 URL 比会永远不相等，
        // 续传等于没做。这里比「去掉时间戳后的稳定部分」。
        if (!resumeKey(url).equals(resumeKey(entry.getResumeUrl()))) return null;
        try {
            if (!Files.exists(file) || Files.size(file) != entry.getResumeOffset()) return null;
        } catch (IOException error) {
            return null;
        }
        return file;
    }

    /** 206 且带 Content-Range 才算续传；服务器忽略 Range 回了 200 就只能从头写。 */
    private static long resumeStart(HttpHeaders headers, int status, long requestedOffset) {
        if (requestedOffset <= 0 || status != 206) return 0L;
        String contentRange = headers.getFirst(HttpHeaders.CONTENT_RANGE);
        if (contentRange == null || !contentRange.startsWith("bytes ")) return 0L;
        int dash = contentRange.indexOf('-');
        if (dash < 0) return 0L;
        try {
            return Long.parseLong(contentRange.substring("bytes ".length(), dash).trim());
        } catch (NumberFormatException error) {
            return 0L;
        }
    }

    /** 从 Content-Range 的总长度或 Content-Length 推算整份文件应有的大小；未知则返回 -1。 */
    private static long declaredTotal(HttpHeaders headers, long start) {
        String contentRange = headers.getFirst(HttpHeaders.CONTENT_RANGE);
        if (contentRange != null) {
            int slash = contentRange.lastIndexOf('/');
            if (slash >= 0) {
                String total = contentRange.substring(slash + 1).trim();
                if (!"*".equals(total)) {
                    try { return Long.parseLong(total); }
                    catch (NumberFormatException ignored) { /* fall through */ }
                }
            }
        }
        String length = headers.getFirst(HttpHeaders.CONTENT_LENGTH);
        if (length != null) {
            try { return start + Long.parseLong(length); }
            catch (NumberFormatException ignored) { /* fall through */ }
        }
        return -1L;
    }

    /**
     * 写完立刻核对长度。对端在 Range 之后给了 200（整份）却被我们以追加方式写入时，
     * 文件会比预期长一倍；这种残缺文件不该当成成品进缓存。
     */
    private static Mono<Void> assertWholeFile(Path file, long expectedSize, long received) {
        return Mono.fromRunnable(() -> {
            if (expectedSize <= 0) return;
            try {
                long actual = Files.size(file);
                if (actual != expectedSize) {
                    throw new IllegalStateException("音频长度不符（应为 " + expectedSize
                            + " 字节，实收 " + actual + " 字节，本次收到 " + received + "）");
                }
            } catch (IOException error) {
                throw new IllegalStateException("无法核对音频长度: " + error.getMessage(), error);
            }
        });
    }

    /**
     * 从 {@code start} 处写入；全新下载时先把旧内容截断，续传时原地往后追加。
     * channel 由 Mono.using 保证在完成、出错、取消三种情况下都会关闭。
     */
    private static Mono<Void> writeAt(Flux<DataBuffer> body, Path target, long start) {
        return Mono.using(
                () -> {
                    AsynchronousFileChannel channel = AsynchronousFileChannel.open(
                            target, StandardOpenOption.WRITE, StandardOpenOption.CREATE);
                    if (start == 0) channel.truncate(0);
                    return channel;
                },
                channel -> DataBufferUtils.write(body, channel, start).then(),
                channel -> {
                    try { channel.close(); } catch (IOException ignored) { /* 已完成的写入不需要再补救 */ }
                },
                true);
    }

    /**
     * 续传的身份：去掉协议与 URL 里 14 位的时间戳段。
     *
     * <p>网易云形如 http://m701.music.126.net/20261205215905/<hash>/jdymusic/obj/…，
     * 时间戳每次解析都变，其余部分指向同一份文件。只比稳定部分才认得出「还是那首歌」。
     */
    private static String resumeKey(String url) {
        if (url == null) return "";
        String bare = url.replaceFirst("^https?://", "");
        bare = bare.replaceFirst("/\\d{14}(?=/)", "");
        return bare;
    }

    private Path stashPartial(CacheEntry entry, Path file) {
        try {
            if (file == null || !Files.exists(file)) return null;
            long size = Files.size(file);
            if (size <= 0) return null;
            entry.setResumeFile(file);
            entry.setResumeOffset(size);
            return file;
        } catch (IOException ignored) {
            // 续传只是优化；拿不到长度就当没有断点。
            return null;
        }
    }

    private static void deleteQuietly(Path file) {
        if (file == null) return;
        try { Files.deleteIfExists(file); }
        catch (IOException ignored) { /* 下次启动的 .part 扫描会兜底清理 */ }
    }

    /** 传输阶段超时：可以续传，也可以换更小的文件，属于可重试。 */
    static final class TransferTooSlowException extends IllegalStateException {
        TransferTooSlowException(String message, Throwable cause) { super(message, cause); }
    }

    private boolean isRateLimit(Throwable error) {
        for (Throwable cause = error; cause != null; cause = cause.getCause()) {
            if (cause instanceof WebClientResponseException response && response.getStatusCode().value() == 429) return true;
        }
        return false;
    }
    /**
     * 续传有进展就多给几次机会。2 次是「换条路走」的经验值，但在慢节点上
     * 分段续传要靠好几次才凑得完整份，用同一个数字会把差一点下完的歌判死。
     * 每轮都有独立的传输预算，所以这里只是在次数上放宽，不放松单轮上限。
     */
    private static int retryLimit(CacheEntry entry) {
        return entry.hasResumeProgress() ? RESUME_RETRY_LIMIT : 2;
    }

    private long retryDelay(Throwable error, int retries) {
        long delay = (1000L << retries) + java.util.concurrent.ThreadLocalRandom.current().nextLong(250);
        for (Throwable cause = error; cause != null; cause = cause.getCause()) {
            if (cause instanceof WebClientResponseException response && response.getStatusCode().value() == 429) {
                delay = 10_000L;
                try { delay = Math.max(delay, Long.parseLong(response.getHeaders().getFirst("Retry-After")) * 1000L); }
                catch (RuntimeException ignored) { /* missing/date-form header */ }
                return Math.min(120_000L, delay);
            }
        }
        return delay;
    }

    private static long elapsedMillis(long startedAtNanos) {
        return (System.nanoTime() - startedAtNanos) / 1_000_000L;
    }

    private Mono<StagedDownload> downloadWithYtDlp(String musicId, String sourceUrl) {
        Path stagingDirectory = cacheDirectory.resolve(".yt-dlp");
        return ytDlpResolver.downloadAudio(sourceUrl, stagingDirectory, musicId)
                .map(downloaded -> new StagedDownload(downloaded.file(), musicId + "." + downloaded.extension()));
    }

    private void completeDownload(String musicId, CacheEntry entry, Path sourcePath, Path destination, String fileName) {
        try {
            try {
                Files.move(sourcePath, destination, StandardCopyOption.REPLACE_EXISTING, StandardCopyOption.ATOMIC_MOVE);
            } catch (java.nio.file.AtomicMoveNotSupportedException ignored) {
                Files.move(sourcePath, destination, StandardCopyOption.REPLACE_EXISTING);
            }
            long size = Files.size(destination);
            long previousSize = entry.getSize();
            entry.setFileName(fileName);
            entry.setSize(size);
            entry.setStatus(CacheStatus.COMPLETED);
            entry.setPhase("ready");
            completedTasks.incrementAndGet();
            currentTotalSize.addAndGet(size - previousSize);
            log.info("Download completed: {} (wait={}ms resolve={}ms transfer={}ms resumed={}B)",
                    fileName, entry.getQueuedMillis(), entry.getResolveMillis(), entry.getTransferMillis(),
                    entry.getResumeOffset());
            eventPublisher.publishEvent(new DownloadStatusEvent(this, musicId));
            ensureCapacity();
        } catch (IOException e) {
            throw new RuntimeException("File write error", e);
        }
    }

    /** Short, user-facing reason for a terminal failure. */
    private static String briefFailure(Throwable error) {
        for (Throwable cause = error; cause != null; cause = cause.getCause()) {
            String message = cause.getMessage();
            if (message == null) continue;
            String text = message.toLowerCase(java.util.Locale.ROOT);
            if (text.contains("sign in to confirm") || text.contains("cookies for the authentication")) {
                return "YouTube 需要登录 cookies（data/yt-cookies.txt）";
            }
            if (text.contains("private video") || text.contains("video unavailable")) {
                return "视频不可用或已被删除";
            }
            String single = message.replaceAll("\\s+", " ").trim();
            if (!single.isEmpty()) return single.length() > 160 ? single.substring(0, 160) : single;
        }
        return null;
    }

    public String failureReason(String musicId) {
        CacheEntry entry = cacheIndex.get(musicId);
        return entry == null ? null : entry.getLastError();
    }

    /** Permanent upstream rejections must not burn two retries and a cool-down window. */
    private static boolean isPermanentFailure(Throwable error) {
        for (Throwable cause = error; cause != null; cause = cause.getCause()) {
            String message = cause.getMessage();
            if (message == null) continue;
            String text = message.toLowerCase(java.util.Locale.ROOT);
            if (text.contains("sign in to confirm") || text.contains("cookies for the authentication")
                    || text.contains("private video") || text.contains("video unavailable")
                    || text.contains("drm protected")) return true;
        }
        return false;
    }

    boolean isRetryableDownloadFailure(Throwable error) {
        if (isPermanentFailure(error)) return false;
        for (Throwable cause = error; cause != null; cause = cause.getCause()) {
            if (cause instanceof WebClientResponseException response) {
                int status = response.getStatusCode().value();
                return status == 403 || status == 408 || status == 429 || status >= 500;
            }
            if (cause instanceof WebClientRequestException || cause instanceof IOException || cause instanceof TimeoutException) {
                return true;
            }
        }
        return false;
    }

    /**
     * LRU 清理策略
     */
    private synchronized void ensureCapacity() {
        if (currentTotalSize.get() <= appProperties.getCache().getMaxSize().toBytes()) return;

        log.info("Cache limit exceeded. Cleaning up...");

        // 按最后访问时间排序
        cacheIndex.values().stream()
                .filter(e -> e.getStatus() == CacheStatus.COMPLETED) // 只删已完成的
                .filter(e -> !scheduler.demanded(e.getId())) // active room windows pin their near-playback files
                .sorted(Comparator.comparingLong(CacheEntry::getLastAccessTime))
                .forEach(entry -> {
                    if (currentTotalSize.get() <= appProperties.getCache().getMaxSize().toBytes()) return; // 容量够了就停

                    try {
                        Path path = cacheDirectory.resolve(entry.getFileName());
                        Files.deleteIfExists(path);
                        currentTotalSize.addAndGet(-entry.getSize());
                        cacheIndex.remove(entry.getId());
                        log.info("Evicted: {}", entry.getFileName());
                    } catch (IOException e) {
                        log.error("Failed to delete {}", entry.getFileName(), e);
                    }
                });
    }

    /**
     * 获取文件访问 URL
     * 返回: /media/id.ext
     */
    public String getLocalUrl(String musicId) {
        CacheEntry entry = cacheIndex.get(musicId);
        if (entry != null && entry.getStatus() == CacheStatus.COMPLETED) {
            touch(musicId);
            return "/media/" + entry.getFileName();
        }
        return null;
    }

    /** 该曲目是否至少成功续传过一次（即传输确实在推进，值得留在同一档音质）。 */
    /**
     * 重新点歌时清掉上一次的失败记录。
     *
     * <p>失败条目会以 {@code FAILED} 留在索引里，而准备窗口只挑「没有状态」的曲目，
     * 于是同一首歌失败一次后就再也不会被提交下载——表现是「秒失败」：队列里有它，
     * 但日志里一次下载都没有。
     */
    public void clearFailure(String musicId) {
        synchronized (admissionLock) {
            CacheEntry entry = cacheIndex.get(musicId);
            if (entry == null || entry.getStatus() != CacheStatus.FAILED) return;
            cacheIndex.remove(musicId, entry);
            log.info("Cleared previous failure for {}, will retry on demand", musicId);
        }
    }

    public boolean hasTransferProgress(String musicId) {
        CacheEntry entry = cacheIndex.get(musicId);
        return entry != null && entry.hasResumeProgress();
    }

    /**
     * 是否值得继续用同一档音质：有进展、但慢到在剩余预算里下不完就不值得。
     *
     * <p>线上「As Time Slips Slowly」就是这种：每轮都能收到 ~900KB，看着像在动，
     * 实际只有 ~22KB/s，10MB 要七分钟。只看「有没有进展」会永远不降档，最后判死。
     */
    public boolean isFastEnoughToFinish(String musicId, long remainingBudgetSeconds) {
        CacheEntry entry = cacheIndex.get(musicId);
        if (entry == null || !entry.hasResumeProgress()) return false;
        long rate = entry.getLastRateBytesPerSec();
        long expected = entry.getExpectedSize();
        if (rate <= 0 || expected <= 0) return true;   // 没速率数据时不轻易降档
        long remainingBytes = Math.max(0, expected - entry.getResumeOffset());
        return remainingBytes / Math.max(1, rate) <= Math.max(1, remainingBudgetSeconds);
    }

    public CacheStatus getStatus(String musicId) {
        CacheEntry entry = cacheIndex.get(musicId);
        return entry == null ? null : entry.getStatus();
    }
    
    public CacheEntry getCacheEntry(String musicId) {
        return cacheIndex.get(musicId);
    }

    private void touch(String musicId) {
        CacheEntry entry = cacheIndex.get(musicId);
        if (entry != null) {
            entry.setLastAccessTime(System.currentTimeMillis());
        }
    }
}
