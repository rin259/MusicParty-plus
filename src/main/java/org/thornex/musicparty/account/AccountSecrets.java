package org.thornex.musicparty.account;

import org.bouncycastle.crypto.generators.Argon2BytesGenerator;
import org.bouncycastle.crypto.params.Argon2Parameters;
import org.springframework.http.HttpStatus;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.SecureRandom;
import java.text.Normalizer;
import java.util.Base64;
import java.util.Locale;
import java.util.Set;

final class AccountSecrets {
    private static final SecureRandom RANDOM = new SecureRandom();
    private static final Base64.Encoder ENCODER = Base64.getUrlEncoder().withoutPadding();
    private static final Base64.Decoder DECODER = Base64.getUrlDecoder();
    private static final Set<String> COMMON = Set.of("123456789012345", "1234567890123456", "passwordpassword",
            "password123456789", "qwertyuiopasdfgh", "letmeinletmeinletmein", "musicpartymusicparty");

    private AccountSecrets() {}

    static String token(int bytes) {
        byte[] value = new byte[bytes];
        RANDOM.nextBytes(value);
        return ENCODER.encodeToString(value);
    }

    static String digest(String secret) {
        return ENCODER.encodeToString(sha256(secret));
    }

    private static byte[] sha256(String secret) {
        try { return MessageDigest.getInstance("SHA-256").digest(secret.getBytes(StandardCharsets.UTF_8)); }
        catch (java.security.NoSuchAlgorithmException impossible) { throw new IllegalStateException(impossible); }
    }

    static String username(String input) {
        String value = input == null ? "" : input.strip().toLowerCase(Locale.ROOT);
        if (!value.matches("[a-z0-9][a-z0-9_.-]{2,31}")) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "账号名须为 3–32 位字母、数字或 . _ -");
        }
        return value;
    }

    static String displayName(String input, String fallback) {
        String name = input == null || input.isBlank() ? fallback : input.strip();
        if (name.codePointCount(0, name.length()) > 32 || name.codePoints().anyMatch(Character::isISOControl)) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "显示昵称最多 32 个字");
        }
        return name;
    }

    static String password(String input) {
        if (input == null || input.length() > 256) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "密码长度不正确");
        return Normalizer.normalize(input, Normalizer.Form.NFC);
    }

    static String createHash(String input, String username) {
        String password = password(input);
        String lower = password.toLowerCase(Locale.ROOT);
        if (password.codePointCount(0, password.length()) < 15 || password.isBlank() || COMMON.contains(lower)
                || lower.equals(username) || lower.chars().distinct().limit(4).count() < 4) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "请使用至少 15 个字的独特密码");
        }
        String salt = token(16);
        return "$argon2id$19m2t1p$" + salt + "$" + ENCODER.encodeToString(derive(password, DECODER.decode(salt)));
    }

    static boolean matches(String input, String stored) {
        String[] parts = stored.split("\\$");
        return MessageDigest.isEqual(DECODER.decode(parts[4]), derive(password(input), DECODER.decode(parts[3])));
    }

    private static byte[] derive(String password, byte[] salt) {
        Argon2BytesGenerator argon = new Argon2BytesGenerator();
        argon.init(new Argon2Parameters.Builder(Argon2Parameters.ARGON2_id)
                .withSalt(salt).withMemoryAsKB(19 * 1024).withIterations(2).withParallelism(1).build());
        byte[] hash = new byte[32];
        argon.generateBytes(password.toCharArray(), hash);
        return hash;
    }
}
