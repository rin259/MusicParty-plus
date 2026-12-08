-dontwarn org.jetbrains.annotations.**
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}

# WebView 注入的桥接对象，混淆后方法名仍需保留（JS 按名字调用）
-keepclassmembers class site.ajdgsu.musicparty.MainActivity$Bridge {
    public *;
}
