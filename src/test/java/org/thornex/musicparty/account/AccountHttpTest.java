package org.thornex.musicparty.account;

import org.junit.jupiter.api.Test;
import org.springframework.mock.web.MockHttpServletRequest;

import static org.junit.jupiter.api.Assertions.assertFalse;
import static org.junit.jupiter.api.Assertions.assertTrue;

class AccountHttpTest {
    @Test
    void trustsExplicitHttpsAliasBehindHttpProxy() {
        var request = new MockHttpServletRequest();
        request.setScheme("http");
        request.addHeader("Host", "music.rin.red");
        request.addHeader("Origin", "https://music.rin.red");

        assertFalse(AccountHttp.sameOrigin(request, AccountHttp.trustedOrigins("https://ajdgsu.online:50820", null)));
        assertTrue(AccountHttp.sameOrigin(request, AccountHttp.trustedOrigins("https://ajdgsu.online:50820",
                " invalid origin, https://music.rin.red ")));
    }

    @Test
    void requiresExactSchemeHostAndPortForConfiguredAliases() {
        var origins = AccountHttp.trustedOrigins("https://ajdgsu.online:50820", "https://music.rin.red");
        for (String origin : new String[]{"http://music.rin.red", "https://music.rin.red:8443",
                "https://music.rin.red.example.org", "https://music.rin.red/path"}) {
            var request = new MockHttpServletRequest();
            request.addHeader("Host", "proxy.internal:8080");
            request.addHeader("Origin", origin);
            assertFalse(AccountHttp.sameOrigin(request, origins), origin);
        }
    }
}
