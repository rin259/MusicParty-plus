import { defineStore } from 'pinia';
import { ref } from 'vue';
import client from '../api/client';

export const accountPath = '/api/account';
export const useAccountStore = defineStore('account', () => {
  const profile = ref(null);
  const sessionId = ref(null);
  const expires = ref(0);
  const opened = ref(false);
  const initialTab = ref('listening');
  let pending;
  let version = 0;
  let afterLogin;

  function apply(state, announce = false) {
    version++;
    profile.value = state?.account ?? null;
    sessionId.value = state?.sessionId ?? null;
    expires.value = state?.expires ?? 0;
    if (announce) localStorage.setItem('mp_account_changed', String(Date.now()));
    return state;
  }

  function refresh() {
    if (pending) return pending;
    const current = version;
    pending = client.get(accountPath).then(state => current === version && apply(state)).finally(() => { pending = null; });
    return pending;
  }

  function open(callback, tab = 'listening') {
    afterLogin = typeof callback === 'function' ? callback : null;
    initialTab.value = tab;
    opened.value = true;
  }

  function close() {
    opened.value = false;
    afterLogin = null;
  }

  function continueAction() {
    const callback = afterLogin;
    if (!callback) return;
    close();
    callback();
  }

  return { profile, sessionId, expires, opened, initialTab, open, openSettings: () => open(null, 'profile'), close, continueAction, refresh, apply };
});
