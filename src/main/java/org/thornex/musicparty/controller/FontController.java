package org.thornex.musicparty.controller;

import org.springframework.http.CacheControl;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.request.WebRequest;
import org.thornex.musicparty.dto.FontMatchResult;
import org.thornex.musicparty.service.FontCatalogService;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Duration;
import java.util.HexFormat;
import java.util.Locale;

/**
 * 在线字体名称匹配接口（仅查询服务端每日缓存的内存目录，返回浏览器直连 CDN 地址）。
 */
@RestController
@RequestMapping("/api/fonts")
public class FontController {

    private final FontCatalogService fontCatalogService;

    public FontController(FontCatalogService fontCatalogService) {
        this.fontCatalogService = fontCatalogService;
    }

    @GetMapping("/match")
    public ResponseEntity<FontMatchResult> matchFont(@RequestParam(name = "name", required = false) String name,
                                                     WebRequest webRequest) {
        FontMatchResult result = fontCatalogService.match(name);
        if (!result.catalogReady()) {
            return ResponseEntity.ok()
                    .cacheControl(CacheControl.noStore())
                    .body(result);
        }

        String normalized = name == null ? "" : name.trim().replaceAll("\\s+", " ").toLowerCase(Locale.ROOT);
        String etag = "\"" + shortHash(result.catalogVersion() + ":" + normalized) + "\"";
        if (webRequest != null && webRequest.checkNotModified(etag)) {
            return null;
        }

        return ResponseEntity.ok()
                .cacheControl(CacheControl.maxAge(Duration.ofHours(1)).cachePublic())
                .eTag(etag)
                .body(result);
    }

    private static String shortHash(String input) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest(input.getBytes(StandardCharsets.UTF_8));
            return HexFormat.of().formatHex(digest, 0, 8);
        } catch (NoSuchAlgorithmException e) {
            return Integer.toHexString(input.hashCode());
        }
    }
}
