package org.thornex.musicparty.dto;

/**
 * 在线字体匹配结果：仅返回元数据与浏览器直连拉取地址，不代理字体文件本身。
 */
public record FontMatchResult(
        boolean matched,
        String provider,
        String id,
        String family,
        String displayName,
        String format,
        String url,
        boolean catalogReady,
        String catalogVersion
) {
    public static FontMatchResult notFound(boolean catalogReady, String catalogVersion) {
        return new FontMatchResult(false, null, null, null, null, null, null, catalogReady, catalogVersion);
    }
}
