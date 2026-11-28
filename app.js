(() => {
  'use strict';

  const API = {
    quran: 'https://equran.id/api/v2',
    prayer: 'https://api.aladhan.com/v1'
  };

  const DEFAULT_CITY = 'Jakarta';
  const DEFAULT_COUNTRY = 'Indonesia';
  const PRAYER_METHOD = 20; // Kementerian Agama Republik Indonesia (AlAdhan)
  const SURAH_CACHE_KEY = 'ruangdzikir:surahs:v2';
  const OFFLINE_SURAHS_KEY = 'ruangdzikir:quran:offline:v1';
  const QURAN_POSITION_KEY = 'ruangdzikir:quran:last-position:v1';
  const SETTINGS_KEY = 'ruangdzikir:settings:v1';
  const TASBIH_KEY = 'ruangdzikir:tasbih:v1';
  const ADHKAR_KEY = 'ruangdzikir:adhkar:v1';
  const POST_PRAYER_KEY = 'ruangdzikir:post-prayer:v2-nu';
  const KAABA = { latitude: 21.422487, longitude: 39.826206 };
  const CITY_COORDS = {
    Balikpapan: [-1.2379, 116.8529],
    Jakarta: [-6.2088, 106.8456],
    Samarinda: [-0.5022, 117.1536],
    Surabaya: [-7.2575, 112.7521],
    Bandung: [-6.9175, 107.6191],
    Yogyakarta: [-7.7956, 110.3695],
    Semarang: [-6.9667, 110.4167],
    Medan: [3.5952, 98.6722],
    Makassar: [-5.1477, 119.4327],
    Palembang: [-2.9761, 104.7754],
    Banjarmasin: [-3.3186, 114.5944],
    Denpasar: [-8.6500, 115.2167]
  };

  const state = {
    currentView: 'home',
    surahs: [],
    filteredSurahs: [],
    prayer: null,
    prayerTimer: null,
    prayerRequestId: 0,
    location: null,
    qibla: {
      latitude: null,
      longitude: null,
      bearing: null,
      heading: null,
      sensorActive: false,
      sensorHandler: null,
      hasAbsoluteHeading: false
    },
    settings: normalizeSettings(getStoredObject(SETTINGS_KEY, {})),
    tasbih: normalizeTasbih(getStoredObject(TASBIH_KEY, {
      count: 0,
      dhikr: 'Subhanallah',
      target: 33,
      vibration: true
    }))
  };

  const $ = (selector, parent = document) => parent.querySelector(selector);
  const $$ = (selector, parent = document) => [...parent.querySelectorAll(selector)];

  document.addEventListener('DOMContentLoaded', init);

  // Permanent dark theme. No OS/browser theme detection is used.
  const enforcePermanentDark = () => {
    document.documentElement.classList.add('dark');
    document.documentElement.dataset.theme = 'dark';
    document.documentElement.style.colorScheme = 'only dark';
    document.documentElement.style.backgroundColor = '#09090b';
    if (document.body) {
      document.body.style.backgroundColor = '#09090b';
      document.body.style.color = '#f4f4f5';
    }
  };
  enforcePermanentDark();

  function init() {
    initNavigation();
    initMobileMenu();
    initLocationModal();
    initQuran();
    initOffline();
    initIqro();
    initAsmaulHusna();
    initAdhkar();
    initPostPrayer();
    initQibla();
    initTasbih();

    $('#footerYear').textContent = new Date().getFullYear();
    refreshIcons();
    requestPrayerTimes();
  }

  function initOffline() {
    const updateConnection = () => {
      const offline = !navigator.onLine;
      const notice = $('#offlineNotice');
      notice.textContent = offline ? 'Mode offline. Dzikir, tasbih, dan surah tersimpan tetap dapat dibuka.' : '';
      notice.classList.toggle('hidden', !offline);
      if (state.currentView === 'quran') {
        if (!offline && (surahListUnavailable || !state.surahs.length)) loadSurahs(true);
        else filterSurahs($('#surahSearch').value);
      }
    };
    window.addEventListener('online', () => {
      updateConnection();
      if ($('#prayerContent').classList.contains('hidden')) requestPrayerTimes();
    });
    window.addEventListener('offline', updateConnection);
    updateConnection();

    if ('serviceWorker' in navigator) {
      const showOfflineReady = () => {
        if (!navigator.serviceWorker.controller) return;
        const status = $('#offlineReady');
        status.textContent = 'Mode offline siap di perangkat ini.';
        status.classList.remove('hidden');
      };
      navigator.serviceWorker.addEventListener('controllerchange', showOfflineReady);
      showOfflineReady();
      navigator.serviceWorker.register('./sw.js').catch(error => {
        console.warn('Mode offline gagal disiapkan.', error);
      });
    }
  }

  function refreshIcons() {
    if (window.lucide) window.lucide.createIcons();
  }

  function initNavigation() {
    $$('[data-view-target]').forEach(btn => {
      btn.addEventListener('click', () => switchView(btn.dataset.viewTarget));
    });
  }

  function switchView(view) {
    if (!['home', 'quran', 'adhkar', 'post-prayer', 'iqro', 'asmaul', 'qibla', 'tasbih', 'mosques'].includes(view)) return;
    if (state.currentView === 'quran' && view !== 'quran') rememberVisibleAyah();
    state.currentView = view;

    $$('.app-view').forEach(section => {
      const active = section.dataset.view === view;
      section.classList.toggle('hidden', !active);
      if (active) {
        section.classList.remove('view-enter');
        void section.offsetWidth;
        section.classList.add('view-enter');
      }
    });

    $$('.nav-link, .mobile-nav-link').forEach(btn => {
      const active = btn.dataset.viewTarget === view;
      btn.classList.toggle('is-active', active);
      if (active) btn.setAttribute('aria-current', 'page');
      else btn.removeAttribute('aria-current');
    });

    $('#mobileMenu').classList.add('hidden');
    $('#mobileMenuButton').setAttribute('aria-expanded', 'false');
    window.scrollTo({ top: 0, behavior: 'smooth' });

    if (view === 'quran') {
      if (navigator.onLine && (!state.surahs.length || surahListUnavailable)) loadSurahs();
      else filterSurahs($('#surahSearch').value);
    }
    if (view === 'adhkar') renderAdhkar();
    if (view === 'post-prayer') renderPostPrayer();
    if (view === 'qibla') renderQibla();
  }

  function initMobileMenu() {
    const button = $('#mobileMenuButton');
    const menu = $('#mobileMenu');
    const closeMenu = () => {
      menu.classList.add('hidden');
      button.setAttribute('aria-expanded', 'false');
    };

    button.addEventListener('click', () => {
      const willOpen = menu.classList.contains('hidden');
      menu.classList.toggle('hidden');
      button.setAttribute('aria-expanded', String(willOpen));
    });

    document.addEventListener('keydown', event => {
      if (event.key === 'Escape') closeMenu();
    });

    window.addEventListener('resize', () => {
      if (window.matchMedia('(min-width: 1200px)').matches) closeMenu();
    });
  }

  // -------------------------
  // Prayer times
  // -------------------------

  function initLocationModal() {
    const modal = $('#locationModal');
    const open = () => {
      modal.classList.remove('hidden');
      modal.classList.add('flex');
      document.body.style.overflow = 'hidden';
    };
    const close = () => {
      modal.classList.add('hidden');
      modal.classList.remove('flex');
      document.body.style.overflow = '';
    };

    $('#openLocationModal').addEventListener('click', open);
    $('#closeLocationModal').addEventListener('click', close);
    modal.addEventListener('click', event => {
      if (event.target === modal) close();
    });
    document.addEventListener('keydown', event => {
      if (event.key === 'Escape' && !modal.classList.contains('hidden')) close();
    });

    $('#useDeviceLocation').addEventListener('click', () => {
      close();
      requestPrayerTimes({ forceDevice: true });
    });

    $('#applyManualCity').addEventListener('click', () => {
      const city = $('#manualCity').value;
      state.settings.prayerMode = 'city';
      state.settings.city = city;
      saveJSON(SETTINGS_KEY, state.settings);
      close();
      requestPrayerTimes();
    });

    $('#refreshPrayer').addEventListener('click', () => requestPrayerTimes({ refresh: true }));
  }

  async function requestPrayerTimes({ forceDevice = false, refresh = false } = {}) {
    const requestId = ++state.prayerRequestId;
    if (!navigator.onLine) {
      setPrayerUI('error', 'Sambungkan ke internet untuk memuat jadwal sholat.');
      return;
    }
    setPrayerUI('loading');

    // Never request browser location during the initial page load. A device
    // location request is only allowed after the visitor explicitly presses
    // "Gunakan lokasi perangkat" (forceDevice: true).
    if (!forceDevice) {
      if (refresh && state.location?.type === 'device') {
        await fetchPrayerByCoordinates(state.location.latitude, state.location.longitude, requestId);
        return;
      }

      const city = state.settings.city || DEFAULT_CITY;
      $('#manualCity').value = city;
      await fetchPrayerByCity(city, requestId);
      return;
    }

    if (!navigator.geolocation) {
      await fallbackToDefaultCity('Geolocation tidak tersedia di browser ini.');
      return;
    }

    navigator.geolocation.getCurrentPosition(
      async pos => {
        if (requestId !== state.prayerRequestId) return;
        const { latitude, longitude } = pos.coords;
        state.settings.prayerMode = 'device';
        saveJSON(SETTINGS_KEY, state.settings);
        await fetchPrayerByCoordinates(latitude, longitude, requestId);
      },
      async () => {
        if (requestId !== state.prayerRequestId) return;
        await fallbackToDefaultCity('Izin lokasi tidak diberikan. Jadwal dialihkan ke Jakarta.', requestId);
      },
      { enableHighAccuracy: false, timeout: 7000, maximumAge: 30 * 60 * 1000 }
    );
  }

  async function fallbackToDefaultCity(message, requestId = state.prayerRequestId) {
    if (requestId !== state.prayerRequestId) return;
    state.settings.prayerMode = 'city';
    state.settings.city = state.settings.city || DEFAULT_CITY;
    saveJSON(SETTINGS_KEY, state.settings);
    showToast(message);
    await fetchPrayerByCity(state.settings.city, requestId);
  }

  async function fetchPrayerByCoordinates(latitude, longitude, requestId = state.prayerRequestId) {
    try {
      const date = formatApiDate(new Date());
      const url = `${API.prayer}/timings/${date}?latitude=${encodeURIComponent(latitude)}&longitude=${encodeURIComponent(longitude)}&method=${PRAYER_METHOD}`;
      const res = await fetchJSON(url, 12000);
      if (requestId !== state.prayerRequestId) return;
      if (res.code !== 200 || !res.data?.timings) throw new Error('Respons jadwal tidak valid.');

      state.location = { type: 'device', latitude, longitude };
      updateQiblaLocation(latitude, longitude, 'Lokasi perangkat');
      $('#locationLabel').textContent = `Lokasi perangkat · ${res.data.meta?.timezone || `${latitude.toFixed(2)}, ${longitude.toFixed(2)}`}`;
      applyPrayerData(res.data);
    } catch (err) {
      if (requestId !== state.prayerRequestId) return;
      await fallbackToDefaultCity('Lokasi ditemukan, tetapi jadwal gagal dimuat. Menggunakan kota manual.', requestId);
    }
  }

  async function fetchPrayerByCity(city, requestId = state.prayerRequestId) {
    if (requestId !== state.prayerRequestId) return;
    const safeCity = sanitizeText(city, DEFAULT_CITY);
    setPrayerUI('loading');
    $('#locationLabel').textContent = `${safeCity}, Indonesia`;
    try {
      const date = formatApiDate(new Date());
      const url = `${API.prayer}/timingsByCity/${date}?city=${encodeURIComponent(safeCity)}&country=${encodeURIComponent(DEFAULT_COUNTRY)}&method=${PRAYER_METHOD}`;
      const res = await fetchJSON(url, 12000);
      if (requestId !== state.prayerRequestId) return;
      if (res.code !== 200 || !res.data?.timings) throw new Error('Respons jadwal tidak valid.');

      state.location = { type: 'city', city };
      applyPrayerData(res.data);
    } catch (err) {
      if (requestId !== state.prayerRequestId) return;
      setPrayerUI('error', err.message || 'Gagal menghubungi layanan jadwal sholat.');
    }
  }

  function applyPrayerData(data) {
    state.prayer = data;
    const timings = data.timings;
    const display = [
      ['Subuh', timings.Fajr, 'sunrise'],
      ['Terbit', timings.Sunrise, 'sun'],
      ['Dzuhur', timings.Dhuhr, 'cloud-sun'],
      ['Ashar', timings.Asr, 'sun-medium'],
      ['Maghrib', timings.Maghrib, 'sunset'],
      ['Isya', timings.Isha, 'moon']
    ];

    $('#prayerDate').textContent = formatIndonesianDate(data.date?.gregorian?.date || null);
    const hijri = data.date?.hijri;
    $('#hijriDate').textContent = hijri ? formatHijriIndonesian(hijri) : 'Tanggal Hijriah';
    $('#prayerMethod').textContent = `Perhitungan: ${data.meta?.method?.name || 'Kementerian Agama Republik Indonesia'} · ${data.meta?.timezone || 'zona waktu setempat'}.`;

    const grid = $('#prayerGrid');
    grid.innerHTML = display.map(([name, time, icon]) => `
      <div class="prayer-item" data-prayer-card="${name}">
        <i data-lucide="${icon}" class="mx-auto h-4 w-4 text-zinc-400"></i>
        <div class="mt-2 text-[11px] font-medium text-zinc-500 !text-zinc-400">${escapeHTML(name)}</div>
        <div class="mt-1 text-sm font-semibold tabular-nums text-zinc-900 !text-zinc-100">${escapeHTML(cleanTime(time))}</div>
      </div>
    `).join('');

    setPrayerUI('content');
    refreshIcons();
    startPrayerCountdown();
  }

  function startPrayerCountdown() {
    clearInterval(state.prayerTimer);
    updatePrayerCountdown();
    state.prayerTimer = setInterval(updatePrayerCountdown, 1000);
  }

  function updatePrayerCountdown() {
    if (!state.prayer?.timings) return;
    const t = state.prayer.timings;
    const timezone = state.prayer.meta?.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone;
    const now = getTimePartsInZone(timezone);
    const nowSeconds = now.hour * 3600 + now.minute * 60 + now.second;
    const prayers = [
      { name: 'Subuh', time: cleanTime(t.Fajr) },
      { name: 'Dzuhur', time: cleanTime(t.Dhuhr) },
      { name: 'Ashar', time: cleanTime(t.Asr) },
      { name: 'Maghrib', time: cleanTime(t.Maghrib) },
      { name: 'Isya', time: cleanTime(t.Isha) }
    ];

    let next = null;
    for (const p of prayers) {
      const sec = hhmmToSeconds(p.time);
      if (sec > nowSeconds) { next = { ...p, diff: sec - nowSeconds }; break; }
    }
    if (!next) {
      const fajr = hhmmToSeconds(prayers[0].time);
      next = { ...prayers[0], diff: (86400 - nowSeconds) + fajr };
    }

    $('#nextPrayerName').textContent = next.name;
    $('#nextPrayerTime').textContent = `Pukul ${next.time}`;
    $('#prayerCountdown').textContent = secondsToClock(next.diff);
    $$('[data-prayer-card]').forEach(card => card.classList.toggle('is-next', card.dataset.prayerCard === next.name));
  }

  function setPrayerUI(mode, message = '') {
    $('#prayerLoading').classList.toggle('hidden', mode !== 'loading');
    $('#prayerContent').classList.toggle('hidden', mode !== 'content');
    $('#prayerError').classList.toggle('hidden', mode !== 'error');
    if (mode === 'error') $('#prayerErrorText').textContent = message;
  }

  // -------------------------
  // Quran
  // -------------------------

  let activeSurah = null;
  let activeSurahData = null;
  let showSavedSurahs = false;
  let surahListUnavailable = false;
  let readerRequest = 0;
  let readingScrollTimer = null;
  let keepResumedAyah = false;

  function savedQuranPosition() {
    const saved = loadJSON(QURAN_POSITION_KEY, null);
    if (!saved || !Number.isInteger(saved.surah) || saved.surah < 1 || saved.surah > 114 ||
        !Number.isInteger(saved.ayah) || saved.ayah < 1 || saved.ayah > 286) return null;
    return saved;
  }

  function surahCacheKey(number) {
    return `ruangdzikir:surah:${number}:v2`;
  }

  function savedOfflineSurahs() {
    return getStoredObject(OFFLINE_SURAHS_KEY, {});
  }

  function updateOfflineSurahButton(saved) {
    $('#saveSurahOffline').textContent = saved ? 'Hapus salinan offline' : 'Simpan untuk offline';
    $('#readerOfflineStatus').textContent = saved ? 'Tersimpan di perangkat' : '';
  }

  function toggleOfflineSurah() {
    if (!activeSurahData) return;
    const saved = savedOfflineSurahs();
    const number = activeSurahData.nomor;
    const remove = Boolean(saved[number]);
    if (remove) delete saved[number];
    else saved[number] = activeSurahData;

    if (!saveJSON(OFFLINE_SURAHS_KEY, saved)) {
      showToast('Penyimpanan browser penuh atau tidak tersedia.');
      return;
    }
    updateOfflineSurahButton(!remove);
    filterSurahs($('#surahSearch').value);
    showToast(remove ? 'Salinan offline dihapus.' : 'Surah siap dibaca offline.');
  }

  function updateContinueReading() {
    const saved = savedQuranPosition();
    let label = '';
    if (saved) {
      const surah = state.surahs.find(item => Number(item.nomor) === saved.surah);
      const name = saved.name || surah?.namaLatin || loadJSON(surahCacheKey(saved.surah), null)?.data?.namaLatin;
      label = `Lanjutkan bacaan · ${sanitizeText(name, `Surah ${saved.surah}`)} ayat ${saved.ayah} →`;
    }
    $$('[data-continue-reading]').forEach(container => {
      container.classList.toggle('hidden', !saved);
      $('button', container).textContent = label;
    });
  }

  function saveReadingPosition(surah, ayah, name) {
    if (!Number.isInteger(surah) || !Number.isInteger(ayah) || ayah < 1) return;
    const saved = savedQuranPosition();
    if (saved?.surah === surah) {
      name = name || saved.name;
      if (saved.ayah === ayah && saved.name === name) return;
    }
    saveJSON(QURAN_POSITION_KEY, { surah, ayah, name });
    updateContinueReading();
  }

  function rememberVisibleAyah() {
    if (state.currentView !== 'quran' || $('#surahReader').classList.contains('hidden') ||
        $('#ayatList').classList.contains('hidden') || !activeSurah || keepResumedAyah) return;
    const cards = [...document.querySelectorAll('#ayatList .ayah-card')];
    const boundary = Math.min(window.innerHeight * 0.45, 300);
    const current = cards.find(card => card.getBoundingClientRect().bottom > boundary) || cards.at(-1);
    if (current) saveReadingPosition(activeSurah, Number(current.id.slice(5)));
  }

  function initQuran() {
    updateContinueReading();
    $$('[data-continue-reading] button').forEach(button => {
      button.addEventListener('click', () => {
        const saved = savedQuranPosition();
        if (!saved) return;
        if (state.currentView !== 'quran') switchView('quran');
        openSurah(saved.surah, saved.ayah);
      });
    });
    // Only reading input should replace a resumed ayah. Focus and navigation can scroll the page too.
    const unlockReadingPosition = () => { keepResumedAyah = false; };
    window.addEventListener('wheel', unlockReadingPosition, { passive: true });
    window.addEventListener('touchmove', unlockReadingPosition, { passive: true });
    window.addEventListener('keydown', event => {
      const scrollKeys = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '];
      if (event.defaultPrevented || !scrollKeys.includes(event.key)) return;
      if (event.key === ' ' && event.target.closest('button, a, input, select, textarea')) return;
      unlockReadingPosition();
    });
    window.addEventListener('pointerdown', event => {
      if (event.clientX >= document.documentElement.clientWidth) unlockReadingPosition();
    });
    window.addEventListener('scroll', () => {
      clearTimeout(readingScrollTimer);
      readingScrollTimer = setTimeout(rememberVisibleAyah, 180);
    }, { passive: true });
    window.addEventListener('pagehide', rememberVisibleAyah);
    $('#surahSearch').addEventListener('input', e => filterSurahs(e.target.value));
    $('#savedSurahsFilter').addEventListener('click', () => {
      showSavedSurahs = !showSavedSurahs;
      filterSurahs($('#surahSearch').value);
    });
    $('#saveSurahOffline').addEventListener('click', toggleOfflineSurah);
    $('#reloadSurahs').addEventListener('click', () => loadSurahs(true));
    $('#backToSurahs').addEventListener('click', closeSurahReader);
    $('#scrollTopReader').addEventListener('click', () => {
      unlockReadingPosition();
      window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  async function loadSurahs(force = false) {
    if (!navigator.onLine) {
      filterSurahs($('#surahSearch').value);
      return;
    }
    if (state.surahs.length && !force && !surahListUnavailable) return;
    $('#surahLoading').classList.remove('hidden');
    $('#surahList').classList.add('hidden');
    $('#reloadSurahs').classList.add('hidden');
    $('#surahCount').textContent = 'Memuat daftar surah...';

    if (!force) {
      const cached = loadJSON(SURAH_CACHE_KEY, null);
      if (cached?.data?.length === 114 && Date.now() - cached.savedAt < 24 * 60 * 60 * 1000) {
        surahListUnavailable = false;
        state.surahs = cached.data;
        filterSurahs($('#surahSearch').value);
        return;
      }
    }

    try {
      const res = await fetchJSON(`${API.quran}/surat`, 15000);
      const list = Array.isArray(res.data) ? res.data : [];
      if (!list.length) throw new Error('Daftar surah kosong.');
      surahListUnavailable = false;
      state.surahs = list;
      saveJSON(SURAH_CACHE_KEY, { savedAt: Date.now(), data: list });
      filterSurahs($('#surahSearch').value);
    } catch (err) {
      surahListUnavailable = true;
      filterSurahs($('#surahSearch').value);
      showToast('Daftar lengkap belum dapat dimuat. Surah tersimpan tetap bisa dibuka.');
    }
  }

  function filterSurahs(query) {
    const saved = savedOfflineSurahs();
    const unavailable = !navigator.onLine || surahListUnavailable;
    const savedOnly = showSavedSurahs || unavailable;
    const surahs = savedOnly ? Object.values(saved) : state.surahs;
    const queryVariants = makeSearchVariants(query);
    if (queryVariants.length === 0) {
      state.filteredSurahs = surahs;
    } else {
      const exactNames = [];
      const otherMatches = [];
      for (const surah of surahs) {
        const names = [surah.namaLatin, surah.nama].flatMap(makeSearchVariants);
        if (queryVariants.some(query => names.includes(query))) {
          exactNames.push(surah);
          continue;
        }
        const fields = [...names, ...[surah.nomor, surah.arti, surah.tempatTurun].flatMap(makeSearchVariants)];
        if (queryVariants.some(query => fields.some(field => field.includes(query)))) otherMatches.push(surah);
      }
      state.filteredSurahs = [...exactNames, ...otherMatches];
    }
    renderSurahs({ saved, savedOnly, unavailable, total: surahs.length });
  }

  function renderSurahs({ saved, savedOnly, unavailable, total }) {
    const list = $('#surahList');
    $('#surahLoading').classList.add('hidden');
    list.classList.remove('hidden');
    const count = state.filteredSurahs.length;
    const suffix = savedOnly ? 'surah tersimpan' : 'surah';
    $('#surahCount').textContent = `${count} dari ${total} ${suffix}`;
    const filter = $('#savedSurahsFilter');
    filter.disabled = unavailable;
    filter.textContent = savedOnly && !unavailable ? 'Lihat semua surah' : 'Surah tersimpan';
    filter.setAttribute('aria-pressed', String(savedOnly));
    $('#reloadSurahs').classList.toggle('hidden', !surahListUnavailable || !navigator.onLine);
    $('#surahEmpty').classList.toggle('hidden', count !== 0);
    $('#surahEmptyTitle').textContent = savedOnly && !total ? 'Belum ada surah tersimpan.' : 'Surah tidak ditemukan.';
    $('#surahEmptyHint').textContent = savedOnly && !total
      ? 'Saat online, buka surah lalu pilih Simpan untuk offline.'
      : 'Coba kata kunci lain.';
    updateContinueReading();

    list.innerHTML = state.filteredSurahs.map(s => `
      <button class="surah-card" data-surah="${Number(s.nomor)}">
        <span class="surah-number">${Number(s.nomor)}</span>
        <span class="min-w-0">
          <span class="block truncate text-sm font-semibold tracking-[-0.015em] text-zinc-900 !text-zinc-100">${escapeHTML(s.namaLatin)}</span>
          <span class="mt-1 block truncate text-xs text-zinc-500 !text-zinc-400">${escapeHTML(s.arti)} · ${escapeHTML(s.tempatTurun)} · ${Number(s.jumlahAyat)} ayat${saved[s.nomor] ? ' · Offline' : ''}</span>
        </span>
        <span class="font-arabic text-xl text-zinc-700 !text-zinc-200" dir="rtl">${escapeHTML(s.nama)}</span>
      </button>
    `).join('');

    $$('[data-surah]', list).forEach(btn => btn.addEventListener('click', () => openSurah(Number(btn.dataset.surah))));
  }

  async function openSurah(number, resumeAyah = 1) {
    if (!Number.isInteger(number) || number < 1 || number > 114) return;
    const request = ++readerRequest;
    activeSurah = null;
    activeSurahData = null;
    $('#readerOfflineActions').classList.add('hidden');
    keepResumedAyah = resumeAyah > 1;
    clearTimeout(readingScrollTimer);
    $('#surahDirectory').classList.add('hidden');
    $('#surahReader').classList.remove('hidden');
    $('#readerLoading').classList.remove('hidden');
    $('#ayatList').classList.add('hidden');
    $('#readerError').classList.add('hidden');
    window.scrollTo({ top: 0, behavior: resumeAyah > 1 ? 'instant' : 'smooth' });

    const basic = state.surahs.find(s => Number(s.nomor) === number);
    $('#readerTitle').textContent = sanitizeText(basic?.namaLatin || `Surah ${number}`, `Surah ${number}`);
    $('#readerMeta').textContent = sanitizeText(basic ? `${basic.tempatTurun} · ${basic.jumlahAyat} ayat` : 'Memuat...', 'Memuat...');

    const saved = savedOfflineSurahs()[number];
    if (saved?.ayat?.length) {
      renderSurahDetail(saved, resumeAyah);
      return;
    }

    const cacheKey = surahCacheKey(number);
    const cached = loadJSON(cacheKey, null);
    if (cached?.data?.ayat?.length && Date.now() - cached.savedAt < 6 * 60 * 60 * 1000) {
      if (request === readerRequest) renderSurahDetail(cached.data, resumeAyah);
      return;
    }

    try {
      if (!navigator.onLine) throw new Error('Buka surah yang tersimpan atau sambungkan ke internet.');
      const res = await fetchJSON(`${API.quran}/surat/${number}`, 18000);
      if (!res.data?.ayat?.length) throw new Error('Ayat tidak tersedia.');
      try { saveJSON(cacheKey, { savedAt: Date.now(), data: res.data }); } catch (_) {}
      if (request === readerRequest) renderSurahDetail(res.data, resumeAyah);
    } catch (err) {
      if (request !== readerRequest) return;
      $('#readerLoading').classList.add('hidden');
      const readerError = $('#readerError');
      readerError.classList.remove('hidden');
      readerError.innerHTML = '';
      const title = document.createElement('strong');
      title.textContent = 'Surah belum dapat dimuat.';
      const message = document.createElement('p');
      message.className = 'mt-1 opacity-80';
      message.textContent = sanitizeText(err.message || 'Silakan kembali dan coba lagi.', 'Silakan kembali dan coba lagi.');
      readerError.appendChild(title);
      readerError.appendChild(message);
    }
  }

  function renderSurahDetail(surah, resumeAyah = 1) {
    const safeSurah = {
      nomor: Number(surah?.nomor) || 1,
      namaLatin: sanitizeText(surah?.namaLatin, 'Surah'),
      tempatTurun: sanitizeText(surah?.tempatTurun, 'Tempat turun'),
      jumlahAyat: Number(surah?.jumlahAyat) || 0,
      arti: sanitizeText(surah?.arti, 'Terjemahan'),
      nama: sanitizeText(surah?.nama),
      ayat: Array.isArray(surah?.ayat) ? surah.ayat.map(({ nomorAyat, teksArab, teksLatin, teksIndonesia }) => ({
        nomorAyat, teksArab, teksLatin, teksIndonesia
      })) : []
    };

    $('#readerTitle').textContent = `${safeSurah.nomor}. ${safeSurah.namaLatin}`;
    $('#readerMeta').textContent = `${safeSurah.tempatTurun} · ${safeSurah.jumlahAyat} ayat · ${safeSurah.arti}`;

    const ayatList = $('#ayatList');
    ayatList.innerHTML = safeSurah.ayat.map(a => `
      <section class="ayah-card" id="ayat-${Number(a.nomorAyat)}">
        <div class="mb-4 flex items-center justify-between gap-4">
          <span class="inline-grid h-8 min-w-8 place-items-center rounded-xl bg-zinc-100 px-2 text-[11px] font-bold text-zinc-600 !bg-zinc-800 !text-zinc-300">${Number(a.nomorAyat)}</span>
          <span class="text-[10px] font-semibold uppercase tracking-[0.15em] text-zinc-400">${escapeHTML(safeSurah.namaLatin)} · ${Number(a.nomorAyat)}</span>
        </div>
        <p class="arabic-text">${escapeHTML(a.teksArab ?? '')}</p>
        <div class="mt-6 border-t border-zinc-100 pt-5 !border-zinc-800/80">
          <p class="latin-text">${escapeHTML(a.teksLatin ?? '')}</p>
          <p class="translation-text mt-3">${escapeHTML(a.teksIndonesia ?? '')}</p>
        </div>
      </section>
    `).join('');

    $('#readerLoading').classList.add('hidden');
    ayatList.classList.remove('hidden');
    activeSurah = safeSurah.nomor;
    activeSurahData = safeSurah;
    updateOfflineSurahButton(Boolean(savedOfflineSurahs()[activeSurah]));
    $('#readerOfflineActions').classList.remove('hidden');
    const ayah = safeSurah.ayat.some(item => Number(item.nomorAyat) === resumeAyah) ? resumeAyah : 1;
    keepResumedAyah = ayah > 1;
    saveReadingPosition(activeSurah, ayah, safeSurah.namaLatin);
    if (ayah > 1) {
      const renderedRequest = readerRequest;
      requestAnimationFrame(() => {
        if (activeSurah !== safeSurah.nomor || renderedRequest !== readerRequest) return;
        const target = document.getElementById(`ayat-${ayah}`);
        if (target) {
          target.style.scrollMarginTop = '8rem';
          target.scrollIntoView({ block: 'start', behavior: 'instant' });
        }
      });
    }
  }

  function closeSurahReader() {
    rememberVisibleAyah();
    ++readerRequest;
    activeSurah = null;
    activeSurahData = null;
    clearTimeout(readingScrollTimer);
    $('#surahReader').classList.add('hidden');
    $('#surahDirectory').classList.remove('hidden');
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // -------------------------
  // Huruf Hijaiyah
  // -------------------------

  function initIqro() {
    const letters = [
      {char:'ا', name:'Alif', sound:'a', example:'اَ', read:'a', hint:'Alif adalah huruf pertama. Bentuk dasarnya tegak dan sederhana.'},
      {char:'ب', name:'Ba', sound:'ba', example:'بَ', read:'ba', hint:'Ba memiliki satu titik di bawah. Bedakan dari Ta dan Tsa.'},
      {char:'ت', name:'Ta', sound:'ta', example:'تَ', read:'ta', hint:'Ta memiliki dua titik di atas.'},
      {char:'ث', name:'Tsa', sound:'tsa', example:'ثَ', read:'tsa', hint:'Tsa memiliki tiga titik di atas.'},
      {char:'ج', name:'Jim', sound:'ja', example:'جَ', read:'ja', hint:'Jim memiliki satu titik di bawah bagian lengkung.'},
      {char:'ح', name:'Ha', sound:'ha', example:'حَ', read:'ha', hint:'Ha ini tidak memiliki titik. Bunyi keluar dari tenggorokan dengan lembut.'},
      {char:'خ', name:'Kha', sound:'kha', example:'خَ', read:'kha', hint:'Kha bentuknya mirip Ha, tetapi memiliki satu titik di atas.'},
      {char:'د', name:'Dal', sound:'da', example:'دَ', read:'da', hint:'Dal berbentuk sederhana dan tidak memiliki titik.'},
      {char:'ذ', name:'Dzal', sound:'dza', example:'ذَ', read:'dza', hint:'Dzal mirip Dal dengan satu titik di atas.'},
      {char:'ر', name:'Ra', sound:'ra', example:'رَ', read:'ra', hint:'Ra memiliki bentuk melengkung ke bawah dan tidak bertitik.'},
      {char:'ز', name:'Zai', sound:'za', example:'زَ', read:'za', hint:'Zai mirip Ra dengan satu titik di atas.'},
      {char:'س', name:'Sin', sound:'sa', example:'سَ', read:'sa', hint:'Sin memiliki tiga gerigi kecil dan tidak bertitik.'},
      {char:'ش', name:'Syin', sound:'sya', example:'شَ', read:'sya', hint:'Syin mirip Sin dengan tiga titik di atas.'},
      {char:'ص', name:'Shad', sound:'sha', example:'صَ', read:'sha', hint:'Shad dibaca lebih tebal daripada Sin.'},
      {char:'ض', name:'Dhad', sound:'dha', example:'ضَ', read:'dha', hint:'Dhad mirip Shad dengan satu titik di atas.'},
      {char:'ط', name:'Tha', sound:'tha', example:'طَ', read:'tha', hint:'Tha dibaca tebal. Bentuknya tegak dengan lengkungan di bagian bawah.'},
      {char:'ظ', name:'Zha', sound:'zha', example:'ظَ', read:'zha', hint:'Zha mirip Tha dengan satu titik di atas.'},
      {char:'ع', name:'Ain', sound:"'a", example:'عَ', read:"'a", hint:'Ain memiliki bentuk khas dan bunyinya keluar dari tengah tenggorokan.'},
      {char:'غ', name:'Ghain', sound:'gha', example:'غَ', read:'gha', hint:'Ghain mirip Ain dengan satu titik di atas.'},
      {char:'ف', name:'Fa', sound:'fa', example:'فَ', read:'fa', hint:'Fa memiliki satu titik di atas.'},
      {char:'ق', name:'Qaf', sound:'qa', example:'قَ', read:'qa', hint:'Qaf memiliki dua titik di atas dan bunyinya lebih dalam daripada Kaf.'},
      {char:'ك', name:'Kaf', sound:'ka', example:'كَ', read:'ka', hint:'Kaf memiliki bentuk khas dengan bagian kecil di tengah.'},
      {char:'ل', name:'Lam', sound:'la', example:'لَ', read:'la', hint:'Lam berbentuk tinggi dan melengkung di bawah.'},
      {char:'م', name:'Mim', sound:'ma', example:'مَ', read:'ma', hint:'Mim dibaca dengan kedua bibir bertemu.'},
      {char:'ن', name:'Nun', sound:'na', example:'نَ', read:'na', hint:'Nun memiliki satu titik di atas.'},
      {char:'ه', name:'Ha', sound:'ha', example:'هَ', read:'ha', hint:'Ha ini berbeda dari ح. Bentuk dan tempat keluarnya bunyi juga berbeda.'},
      {char:'و', name:'Wau', sound:'wa', example:'وَ', read:'wa', hint:'Wau berbentuk kecil melengkung. Dapat menjadi huruf mad pada kondisi tertentu.'},
      {char:'ي', name:'Ya', sound:'ya', example:'يَ', read:'ya', hint:'Ya memiliki dua titik di bawah pada bentuk dasarnya.'}
    ];

    const grid = $('#hijaiyahGrid');
    let active = 0;

    grid.innerHTML = letters.map((item, i) => `
      <button class="hijaiyah-char ${i === 0 ? 'is-active' : ''}" type="button" data-hijaiyah="${i}" aria-label="${escapeHTML(item.name)}">${escapeHTML(item.char)}</button>
    `).join('');

    const renderLetter = (index) => {
      active = index;
      const item = letters[index];
      $('#hijaiyahIndex').textContent = `Huruf ${String(index + 1).padStart(2,'0')}`;
      $('#hijaiyahName').textContent = item.name;
      $('#hijaiyahLetter').textContent = item.char;
      $('#hijaiyahLatin').textContent = item.name;
      $('#hijaiyahSound').textContent = item.sound;
      $('#hijaiyahExample').textContent = item.example;
      $('#hijaiyahExampleRead').textContent = `dibaca: ${item.read}`;
      $('#hijaiyahHint').textContent = item.hint;
      $$('.hijaiyah-char').forEach((btn, i) => btn.classList.toggle('is-active', i === index));
    };

    $$('[data-hijaiyah]').forEach(btn => {
      btn.addEventListener('click', () => renderLetter(Number(btn.dataset.hijaiyah)));
    });

    $('#nextHijaiyah').addEventListener('click', () => {
      const next = (active + 1) % letters.length;
      renderLetter(next);
      document.querySelector(`[data-hijaiyah="${next}"]`)?.scrollIntoView({behavior:'smooth', block:'nearest', inline:'nearest'});
    });

    renderLetter(0);
    refreshIcons();
  }


  // -------------------------
  // Asmaul Husna
  // -------------------------

  function initAsmaulHusna() {
    const names = [
      ['الرَّحْمَنُ','Ar-Rahman','Yang Maha Pengasih'],
      ['الرَّحِيمُ','Ar-Rahim','Yang Maha Penyayang'],
      ['الْمَلِكُ','Al-Malik','Yang Maha Merajai'],
      ['الْقُدُّوسُ','Al-Quddus','Yang Maha Suci'],
      ['السَّلَامُ','As-Salam','Yang Maha Memberi Kesejahteraan'],
      ['الْمُؤْمِنُ','Al-Mu’min','Yang Maha Memberi Keamanan'],
      ['الْمُهَيْمِنُ','Al-Muhaimin','Yang Maha Memelihara'],
      ['الْعَزِيزُ','Al-‘Aziz','Yang Maha Perkasa'],
      ['الْجَبَّارُ','Al-Jabbar','Yang Maha Kuasa'],
      ['الْمُتَكَبِّرُ','Al-Mutakabbir','Yang Maha Megah'],
      ['الْخَالِقُ','Al-Khaliq','Yang Maha Pencipta'],
      ['الْبَارِئُ','Al-Bari’','Yang Maha Mengadakan'],
      ['الْمُصَوِّرُ','Al-Musawwir','Yang Maha Membentuk Rupa'],
      ['الْغَفَّارُ','Al-Ghaffar','Yang Maha Pengampun'],
      ['الْقَهَّارُ','Al-Qahhar','Yang Maha Menundukkan'],
      ['الْوَهَّابُ','Al-Wahhab','Yang Maha Pemberi Karunia'],
      ['الرَّزَّاقُ','Ar-Razzaq','Yang Maha Pemberi Rezeki'],
      ['الْفَتَّاحُ','Al-Fattah','Yang Maha Pembuka'],
      ['اَلْعَلِيْمُ','Al-‘Alim','Yang Maha Mengetahui'],
      ['الْقَابِضُ','Al-Qabid','Yang Maha Menyempitkan'],
      ['الْبَاسِطُ','Al-Basit','Yang Maha Melapangkan'],
      ['الْخَافِضُ','Al-Khafid','Yang Maha Merendahkan'],
      ['الرَّافِعُ','Ar-Rafi’','Yang Maha Meninggikan'],
      ['الْمُعِزُّ','Al-Mu‘izz','Yang Maha Memuliakan'],
      ['المُذِلُّ','Al-Muzill','Yang Maha Menghinakan'],
      ['السَّمِيعُ','As-Sami’','Yang Maha Mendengar'],
      ['الْبَصِيرُ','Al-Basir','Yang Maha Melihat'],
      ['الْحَكَمُ','Al-Hakam','Yang Maha Menetapkan'],
      ['الْعَدْلُ','Al-‘Adl','Yang Maha Adil'],
      ['اللَّطِيفُ','Al-Latif','Yang Maha Lembut'],
      ['الْخَبِيرُ','Al-Khabir','Yang Maha Mengetahui Rahasia'],
      ['الْحَلِيمُ','Al-Halim','Yang Maha Penyantun'],
      ['الْعَظِيمُ','Al-‘Azim','Yang Maha Agung'],
      ['الْغَفُورُ','Al-Ghafur','Yang Maha Pengampun'],
      ['الشَّكُورُ','Asy-Syakur','Yang Maha Membalas Kebaikan'],
      ['الْعَلِيُّ','Al-‘Aliyy','Yang Maha Tinggi'],
      ['الْكَبِيرُ','Al-Kabir','Yang Maha Besar'],
      ['الْحَفِيظُ','Al-Hafiz','Yang Maha Memelihara'],
      ['المُقِيت','Al-Muqit','Yang Maha Pemberi Kecukupan'],
      ['الْحسِيبُ','Al-Hasib','Yang Maha Membuat Perhitungan'],
      ['الْجَلِيلُ','Al-Jalil','Yang Maha Luhur'],
      ['الْكَرِيمُ','Al-Karim','Yang Maha Pemurah'],
      ['الرَّقِيبُ','Ar-Raqib','Yang Maha Mengawasi'],
      ['الْمُجِيبُ','Al-Mujib','Yang Maha Mengabulkan'],
      ['الْوَاسِعُ','Al-Wasi’','Yang Maha Luas'],
      ['الْحَكِيمُ','Al-Hakim','Yang Maha Bijaksana'],
      ['الْوَدُودُ','Al-Wadud','Yang Maha Mengasihi'],
      ['الْمَجِيدُ','Al-Majid','Yang Maha Mulia'],
      ['الْبَاعِثُ','Al-Ba’its','Yang Maha Membangkitkan'],
      ['الشَّهِيدُ','Asy-Syahid','Yang Maha Menyaksikan'],
      ['الْحَقُّ','Al-Haqq','Yang Maha Benar'],
      ['الْوَكِيلُ','Al-Wakil','Yang Maha Memelihara'],
      ['الْقَوِيُّ','Al-Qawiyy','Yang Maha Kuat'],
      ['الْمَتِينُ','Al-Matin','Yang Maha Kokoh'],
      ['الْوَلِيُّ','Al-Waliyy','Yang Maha Melindungi'],
      ['الْحَمِيدُ','Al-Hamid','Yang Maha Terpuji'],
      ['الْمُحْصِي','Al-Muhsi','Yang Maha Menghitung'],
      ['الْمُبْدِئُ','Al-Mubdi’','Yang Maha Memulai'],
      ['الْمُعِيدُ','Al-Mu’id','Yang Maha Mengembalikan Kehidupan'],
      ['الْمُحْيِي','Al-Muhyi','Yang Maha Menghidupkan'],
      ['اَلْمُمِيتُ','Al-Mumit','Yang Maha Mematikan'],
      ['الْحَيُّ','Al-Hayy','Yang Maha Hidup'],
      ['الْقَيُّومُ','Al-Qayyum','Yang Maha Mandiri'],
      ['الْوَاجِدُ','Al-Wajid','Yang Maha Menemukan'],
      ['الْمَاجِدُ','Al-Maajid','Yang Maha Mulia'],
      ['الْواحِدُ','Al-Wahid','Yang Maha Tunggal'],
      ['اَلاَحَدُ','Al-Ahad','Yang Maha Esa'],
      ['الصَّمَدُ','As-Samad','Yang Maha Dibutuhkan'],
      ['الْقَادِرُ','Al-Qadir','Yang Maha Menentukan'],
      ['الْمُقْتَدِرُ','Al-Muqtadir','Yang Maha Berkuasa'],
      ['الْمُقَدِّمُ','Al-Muqaddim','Yang Maha Mendahulukan'],
      ['الْمُؤَخِّرُ','Al-Mu’akhkhir','Yang Maha Mengakhirkan'],
      ['الأوَّلُ','Al-Awwal','Yang Maha Awal'],
      ['الآخِرُ','Al-Akhir','Yang Maha Akhir'],
      ['الظَّاهِرُ','Az-Zahir','Yang Maha Nyata'],
      ['الْبَاطِنُ','Al-Batin','Yang Maha Ghaib'],
      ['الْوَالِي','Al-Wali','Yang Maha Memerintah'],
      ['الْمُتَعَالِي','Al-Muta’ali','Yang Maha Tinggi'],
      ['الْبَرُّ','Al-Barr','Yang Maha Penderma'],
      ['التَّوَابُ','At-Tawwab','Yang Maha Penerima Tobat'],
      ['الْمُنْتَقِمُ','Al-Muntaqim','Yang Maha Pemberi Balasan'],
      ['العَفُوُّ','Al-‘Afuww','Yang Maha Pemaaf'],
      ['الرَّؤُوفُ','Ar-Ra’uf','Yang Maha Belas Kasih'],
      ['مَالِكُ الْمُلْكِ','Malikul-Mulk','Yang Maha Penguasa Kerajaan'],
      ['ذُوالْجَلَالِ وَالإكْرَامِ','Dzul-Jalali wal-Ikram','Yang Memiliki Kebesaran dan Kemuliaan'],
      ['الْمُقْسِطُ','Al-Muqsit','Yang Maha Adil'],
      ['الْجَامِعُ','Al-Jami’','Yang Maha Mengumpulkan'],
      ['الْغَنِيُّ','Al-Ghaniyy','Yang Maha Kaya'],
      ['الْمُغْنِي','Al-Mughni','Yang Maha Memberi Kekayaan'],
      ['اَلْمَانِعُ','Al-Mani’','Yang Maha Mencegah'],
      ['الضَّارَّ','Ad-Darr','Yang Maha Menimpakan Kemudaratan'],
      ['النَّافِعُ','An-Nafi’','Yang Maha Memberi Manfaat'],
      ['النُّورُ','An-Nur','Yang Maha Bercahaya'],
      ['الْهَادِي','Al-Hadi','Yang Maha Pemberi Petunjuk'],
      ['الْبَدِيعُ','Al-Badi’','Yang Maha Pencipta Tanpa Contoh'],
      ['اَلْبَاقِي','Al-Baqi','Yang Maha Kekal'],
      ['الْوَارِثُ','Al-Warits','Yang Maha Pewaris'],
      ['الرَّشِيدُ','Ar-Rasyid','Yang Maha Membimbing'],
      ['الصَّبُورُ','As-Sabur','Yang Maha Sabar']
    ];

    const grid = $('#asmaulGrid');
    const search = $('#asmaulSearch');
    const count = $('#asmaulCount');
    const empty = $('#asmaulEmpty');
    const clear = $('#clearAsmaulSearch');

    const render = (query = '') => {
      const queryVariants = makeSearchVariants(query);
      const filtered = names.filter(([arabic, latin, meaning]) => {
        if (queryVariants.length === 0) return true;
        const fieldVariants = [arabic, latin, meaning].flatMap(makeSearchVariants);
        return queryVariants.some(q => fieldVariants.some(value => value.includes(q)));
      });

      grid.innerHTML = filtered.map((item) => {
        const originalIndex = names.indexOf(item) + 1;
        const [arabic, latin, meaning] = item;
        return `
          <article class="asmaul-card">
            <div class="asmaul-card-head">
              <span class="asmaul-number">${String(originalIndex).padStart(2, '0')}</span>
              <span class="asmaul-translit">${escapeHTML(latin)}</span>
            </div>
            <div class="asmaul-arabic" dir="rtl">${escapeHTML(arabic)}</div>
            <h3 class="asmaul-name">${escapeHTML(latin)}</h3>
            <p class="asmaul-meaning">${escapeHTML(meaning)}</p>
          </article>`;
      }).join('');

      count.textContent = queryVariants.length ? `${filtered.length} dari 99 nama` : '99 nama';
      empty.classList.toggle('hidden', filtered.length > 0);
      grid.classList.toggle('hidden', filtered.length === 0);
      clear.classList.toggle('hidden', queryVariants.length === 0);
    };

    search.addEventListener('input', e => render(e.target.value));
    clear.addEventListener('click', () => {
      search.value = '';
      render();
      search.focus();
    });

    render();
  }

  // -------------------------
  // Qibla compass
  // -------------------------

  function initQibla() {
    $('#qiblaUseLocation')?.addEventListener('click', requestQiblaLocation);
    $('#qiblaEnableCompass')?.addEventListener('click', enableCompassSensor);
    $('#qiblaUseCity')?.addEventListener('click', () => {
      const city = $('#qiblaCity').value;
      const coords = CITY_COORDS[city];
      if (!coords) return;
      updateQiblaLocation(coords[0], coords[1], `${city}, Indonesia`);
      showToast(`Arah kiblat dihitung dari ${city}.`);
    });

    const preferredCity = state.settings.city && CITY_COORDS[state.settings.city] ? state.settings.city : DEFAULT_CITY;
    if ($('#qiblaCity')) $('#qiblaCity').value = preferredCity;
    const coords = CITY_COORDS[preferredCity];
    if (coords) updateQiblaLocation(coords[0], coords[1], `${preferredCity}, Indonesia`, false);
  }

  function requestQiblaLocation() {
    if (!navigator.geolocation) {
      showToast('Geolocation tidak tersedia. Pilih kota secara manual.');
      return;
    }

    const btn = $('#qiblaUseLocation');
    const previous = btn.innerHTML;
    btn.disabled = true;
    btn.innerHTML = '<span class="qibla-spinner"></span>Mencari lokasi...';

    navigator.geolocation.getCurrentPosition(
      pos => {
        btn.disabled = false;
        btn.innerHTML = previous;
        updateQiblaLocation(pos.coords.latitude, pos.coords.longitude, 'Lokasi perangkat');
        refreshIcons();
        showToast('Lokasi ditemukan. Arah kiblat diperbarui.');
      },
      () => {
        btn.disabled = false;
        btn.innerHTML = previous;
        refreshIcons();
        showToast('Izin lokasi tidak diberikan. Gunakan pilihan kota.');
      },
      { enableHighAccuracy: true, timeout: 10000, maximumAge: 5 * 60 * 1000 }
    );
  }

  function updateQiblaLocation(latitude, longitude, label = 'Lokasi perangkat', announce = true) {
    if (!Number.isFinite(Number(latitude)) || !Number.isFinite(Number(longitude))) return;
    state.qibla.latitude = Number(latitude);
    state.qibla.longitude = Number(longitude);
    state.qibla.bearing = calculateBearing(latitude, longitude, KAABA.latitude, KAABA.longitude);
    state.qibla.distance = calculateDistance(latitude, longitude, KAABA.latitude, KAABA.longitude);
    state.qibla.locationLabel = label;
    renderQibla();
    if (announce && state.currentView === 'qibla') refreshIcons();
  }

  function renderQibla() {
    if (!$('#qiblaArrow')) return;
    const q = state.qibla;
    $('#qiblaLocationLabel').textContent = q.locationLabel || 'Belum ditentukan';
    $('#qiblaBearing').textContent = Number.isFinite(q.bearing) ? `${q.bearing.toFixed(1)}°` : '—';
    $('#qiblaDistance').textContent = Number.isFinite(q.distance) ? `${Math.round(q.distance).toLocaleString('id-ID')} km` : '—';
    $('#deviceHeading').textContent = Number.isFinite(q.heading) ? `${Math.round(q.heading)}°` : '—';

    if (!Number.isFinite(q.bearing)) {
      $('#qiblaArrow').style.transform = 'rotate(0deg)';
      $('#qiblaLiveStatus').textContent = 'Aktifkan lokasi untuk menghitung arah kiblat.';
      $('#qiblaCompassWrap').classList.remove('is-aligned');
      return;
    }

    const relative = Number.isFinite(q.heading) ? normalizeDegrees(q.bearing - q.heading) : q.bearing;
    $('#qiblaArrow').style.transform = `rotate(${relative}deg)`;

    if (Number.isFinite(q.heading)) {
      const signed = normalizeSignedDegrees(relative);
      const aligned = Math.abs(signed) <= 5;
      $('#qiblaCompassWrap').classList.toggle('is-aligned', aligned);
      $('#qiblaLiveStatus').textContent = aligned
        ? 'Arah ponsel sudah menghadap kiblat.'
        : signed > 0
          ? `Putar sekitar ${Math.round(Math.abs(signed))}° ke kanan.`
          : `Putar sekitar ${Math.round(Math.abs(signed))}° ke kiri.`;
    } else {
      $('#qiblaCompassWrap').classList.remove('is-aligned');
      $('#qiblaLiveStatus').textContent = `Kiblat berada pada azimut ${q.bearing.toFixed(1)}° dari utara. Aktifkan kompas untuk panduan langsung.`;
    }
  }

  async function enableCompassSensor() {
    if (typeof DeviceOrientationEvent === 'undefined') {
      showToast('Sensor kompas tidak tersedia di perangkat ini.');
      $('#qiblaLiveStatus').textContent = 'Sensor kompas tidak tersedia. Gunakan nilai azimut sebagai panduan.';
      return;
    }

    try {
      if (typeof DeviceOrientationEvent.requestPermission === 'function') {
        const permission = await DeviceOrientationEvent.requestPermission();
        if (permission !== 'granted') throw new Error('Izin sensor tidak diberikan.');
      }

      const handler = event => {
        const heading = getDeviceHeading(event);
        if (!Number.isFinite(heading)) return;

        if (state.qibla.hasAbsoluteHeading && !event.absolute && !('webkitCompassHeading' in event)) return;
        if (event.absolute) state.qibla.hasAbsoluteHeading = true;

        state.qibla.heading = smoothHeading(state.qibla.heading, heading);
        if (!state.qibla.sensorActive) {
          state.qibla.sensorActive = true;
          setCompassButtonState('Kompas aktif');
        }
        renderQibla();
      };

      if (state.qibla.sensorHandler) {
        window.removeEventListener('deviceorientationabsolute', state.qibla.sensorHandler, true);
        window.removeEventListener('deviceorientation', state.qibla.sensorHandler, true);
      }
      state.qibla.sensorHandler = handler;
      window.addEventListener('deviceorientationabsolute', handler, true);
      window.addEventListener('deviceorientation', handler, true);
      state.qibla.sensorActive = false;
      state.qibla.heading = null;
      state.qibla.hasAbsoluteHeading = false;
      setCompassButtonState('Menunggu sensor...');
      showToast('Kompas aktif. Letakkan ponsel mendatar.');
    } catch (err) {
      showToast(err.message || 'Kompas tidak dapat diaktifkan.');
    }
  }

  function setCompassButtonState(label) {
    const button = $('#qiblaEnableCompass');
    if (!button) return;
    button.textContent = '';
    const icon = document.createElement('i');
    icon.setAttribute('data-lucide', 'compass');
    icon.className = 'h-4 w-4';
    const text = document.createElement('span');
    text.textContent = sanitizeText(label, 'Kompas');
    button.appendChild(icon);
    button.appendChild(text);
    refreshIcons();
  }

  function getDeviceHeading(event) {
    if (typeof event.webkitCompassHeading === 'number') {
      return normalizeDegrees(event.webkitCompassHeading);
    }

    if (typeof event.alpha !== 'number') return null;

    const screenAngle = screen.orientation?.angle ?? window.orientation ?? 0;
    return normalizeDegrees(360 - event.alpha + Number(screenAngle));
  }

  function smoothHeading(previous, next) {
    if (!Number.isFinite(previous)) return next;
    const delta = normalizeSignedDegrees(next - previous);
    return normalizeDegrees(previous + delta * 0.18);
  }

  function calculateBearing(lat1, lon1, lat2, lon2) {
    const φ1 = toRad(Number(lat1));
    const φ2 = toRad(Number(lat2));
    const Δλ = toRad(Number(lon2) - Number(lon1));
    const y = Math.sin(Δλ) * Math.cos(φ2);
    const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
    return normalizeDegrees(toDeg(Math.atan2(y, x)));
  }

  function calculateDistance(lat1, lon1, lat2, lon2) {
    const earthRadiusKm = 6371.0088;
    const φ1 = toRad(Number(lat1));
    const φ2 = toRad(Number(lat2));
    const Δφ = toRad(Number(lat2) - Number(lat1));
    const Δλ = toRad(Number(lon2) - Number(lon1));
    const a = Math.sin(Δφ / 2) ** 2 + Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) ** 2;
    return earthRadiusKm * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  }

  function normalizeDegrees(value) {
    return (Number(value) % 360 + 360) % 360;
  }

  function normalizeSignedDegrees(value) {
    const degrees = normalizeDegrees(value);
    return degrees > 180 ? degrees - 360 : degrees;
  }

  function toRad(value) {
    return Number(value) * Math.PI / 180;
  }

  function toDeg(value) {
    return Number(value) * 180 / Math.PI;
  }

  // -------------------------
  // Dzikir pagi dan petang
  // -------------------------

  // Pilihan bacaan pagi dan petang. Setiap item menyertakan sumber yang bisa dibuka.
  // Makna di bawah diringkas sendiri; teks Arab dan jumlah pengulangan dicek pada rujukan.
  const ADHKAR = [
    {
      id: 'kursi', title: 'Ayat Kursi', subtitle: 'Al-Baqarah · 2:255', repetitions: 1,
      arabic: 'اللّهُ لَا إِلَٰهَ إِلَّا هُوَ الْحَيُّ الْقَيُّومُ ۚ لَا تَأْخُذُهُ سِنَةٌ وَلَا نَوْمٌ ۚ لَهُ مَا فِي السَّمَاوَاتِ وَمَا فِي الْأَرْضِ ۗ مَنْ ذَا الَّذِي يَشْفَعُ عِنْدَهُ إِلَّا بِإِذْنِهِ ۚ يَعْلَمُ مَا بَيْنَ أَيْدِيهِمْ وَمَا خَلْفَهُمْ ۖ وَلَا يُحِيطُونَ بِشَيْءٍ مِنْ عِلْمِهِ إِلَّا بِمَا شَاءَ ۚ وَسِعَ كُرْسِيُّهُ السَّمَاوَاتِ وَالْأَرْضَ ۖ وَلَا يَؤُودُهُ حِفْظُهُمَا ۚ وَهُوَ الْعَلِيُّ الْعَظِيمُ',
      latin: 'Allāhu lā ilāha illā huwal-ḥayyul-qayyūm. Lā ta’khudzu-hū sinatuw wa lā naum. Lahū mā fis-samāwāti wa mā fil-arḍ. Man dzalladzī yasyfa‘u ‘indahū illā bi’idznīh. Ya‘lamu mā baina aidīhim wa mā khalfahum. Wa lā yuḥīṭūna bisyai’im min ‘ilmihī illā bimā syā’. Wasi‘a kursiyyuhus-samāwāti wal-arḍ. Wa lā ya’ūduhū ḥifẓuhumā. Wa huwal-‘aliyyul-‘aẓīm.',
      meaning: 'Allah satu-satunya Tuhan, Mahahidup dan terus mengurus makhluk-Nya. Dia tidak mengantuk atau tidur. Segala yang di langit dan bumi milik-Nya; ilmu dan kekuasaan-Nya meliputi semuanya, dan menjaga keduanya tidak memberatkan-Nya.',
      source: 'Al-Baqarah 2:255 · Hisn al-Muslim 75', url: 'https://sunnah.com/hisn:75'
    },
    {
      id: 'ikhlas', title: 'Al-Ikhlas', subtitle: 'Surah 112 · empat ayat', repetitions: 3,
      arabic: 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ ۞ قُلْ هُوَ اللَّهُ أَحَدٌ ۞ اللَّهُ الصَّمَدُ ۞ لَمْ يَلِدْ وَلَمْ يُولَدْ ۞ وَلَمْ يَكُنْ لَهُ كُفُوًا أَحَدٌ',
      latin: 'Bismillāhir-raḥmānir-raḥīm. Qul huwallāhu aḥad. Allāhuṣ-ṣamad. Lam yalid wa lam yūlad. Wa lam yakul lahū kufuwan aḥad.',
      meaning: 'Katakanlah: Allah Maha Esa, tempat bergantung segala sesuatu. Dia tidak beranak dan tidak diperanakkan; tidak ada yang setara dengan-Nya.',
      source: 'Al-Ikhlas 112:1–4 · Hisn al-Muslim 76', url: 'https://sunnah.com/hisn:76'
    },
    {
      id: 'falaq', title: 'Al-Falaq', subtitle: 'Surah 113 · lima ayat', repetitions: 3,
      arabic: 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ ۞ قُلْ أَعُوذُ بِرَبِّ الْفَلَقِ ۞ مِنْ شَرِّ مَا خَلَقَ ۞ وَمِنْ شَرِّ غَاسِقٍ إِذَا وَقَبَ ۞ وَمِنْ شَرِّ النَّفَّاثَاتِ فِي الْعُقَدِ ۞ وَمِنْ شَرِّ حَاسِدٍ إِذَا حَسَدَ',
      latin: 'Bismillāhir-raḥmānir-raḥīm. Qul a‘ūdzu birabbil-falaq. Min syarri mā khalaq. Wa min syarri ghāsiqin idzā waqab. Wa min syarrin-naffātsāti fil-‘uqad. Wa min syarri ḥāsidin idzā ḥasad.',
      meaning: 'Memohon perlindungan kepada Tuhan yang menguasai waktu subuh dari keburukan makhluk, kegelapan, sihir, dan kedengkian.',
      source: 'Al-Falaq 113:1–5 · Hisn al-Muslim 76', url: 'https://sunnah.com/hisn:76'
    },
    {
      id: 'nas', title: 'An-Nas', subtitle: 'Surah 114 · enam ayat', repetitions: 3,
      arabic: 'بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ ۞ قُلْ أَعُوذُ بِرَبِّ النَّاسِ ۞ مَلِكِ النَّاسِ ۞ إِلَٰهِ النَّاسِ ۞ مِنْ شَرِّ الْوَسْوَاسِ الْخَنَّاسِ ۞ الَّذِي يُوَسْوِسُ فِي صُدُورِ النَّاسِ ۞ مِنَ الْجِنَّةِ وَالنَّاسِ',
      latin: 'Bismillāhir-raḥmānir-raḥīm. Qul a‘ūdzu birabbin-nās. Malikin-nās. Ilāhin-nās. Min syarril-waswāsil-khannās. Alladzī yuwaswisu fī ṣudūrin-nās. Minal-jinnati wan-nās.',
      meaning: 'Memohon perlindungan kepada Tuhan, Raja, dan sembahan manusia dari bisikan jahat yang datang dari jin maupun manusia.',
      source: 'An-Nas 114:1–6 · Hisn al-Muslim 76', url: 'https://sunnah.com/hisn:76'
    },
    {
      id: 'day', title: 'Doa memasuki pagi', subtitle: 'Doa sesuai waktu · satu kali', repetitions: 1,
      morning: {
        arabic: 'اللَّهُمَّ بِكَ أَصْبَحْنَا وَبِكَ أَمْسَيْنَا وَبِكَ نَحْيَا وَبِكَ نَمُوتُ وَإِلَيْكَ النُّشُورُ',
        latin: 'Allāhumma bika aṣbaḥnā, wa bika amsainā, wa bika naḥyā, wa bika namūt, wa ilaikan-nusyūr.',
        meaning: 'Ya Allah, dengan pertolongan-Mu kami memasuki pagi dan petang, hidup dan mati; kepada-Mu kebangkitan.'
      },
      evening: {
        arabic: 'اللَّهُمَّ بِكَ أَمْسَيْنَا وَبِكَ أَصْبَحْنَا وَبِكَ نَحْيَا وَبِكَ نَمُوتُ وَإِلَيْكَ الْمَصِيرُ',
        latin: 'Allāhumma bika amsainā, wa bika aṣbaḥnā, wa bika naḥyā, wa bika namūt, wa ilaikal-maṣīr.',
        meaning: 'Ya Allah, dengan pertolongan-Mu kami memasuki petang dan pagi, hidup dan mati; kepada-Mu tempat kembali.'
      },
      source: 'Hisn al-Muslim 78 · At-Tirmidzi', url: 'https://sunnah.com/hisn:78'
    },
    {
      id: 'istighfar', title: 'Sayyidul Istighfar', subtitle: 'Permohonan ampun · satu kali', repetitions: 1,
      arabic: 'اللَّهُمَّ أَنْتَ رَبِّي لَا إِلَٰهَ إِلَّا أَنْتَ خَلَقْتَنِي وَأَنَا عَبْدُكَ وَأَنَا عَلَى عَهْدِكَ وَوَعْدِكَ مَا اسْتَطَعْتُ أَعُوذُ بِكَ مِنْ شَرِّ مَا صَنَعْتُ أَبُوءُ لَكَ بِنِعْمَتِكَ عَلَيَّ وَأَبُوءُ بِذَنْبِي فَاغْفِرْ لِي فَإِنَّهُ لَا يَغْفِرُ الذُّنُوبَ إِلَّا أَنْتَ',
      latin: 'Allāhumma anta rabbī lā ilāha illā anta, khalaqtanī wa anā ‘abduka, wa anā ‘alā ‘ahdika wa wa‘dika mastaṭa‘t. A‘ūdzu bika min syarri mā ṣana‘t. Abū’u laka bini‘matika ‘alayya wa abū’u bidzanbī, faghfir lī fa innahū lā yaghfirudz-dzunūba illā anta.',
      meaning: 'Ya Allah, Engkaulah Tuhanku. Aku mengakui nikmat-Mu dan dosaku, berlindung dari keburukan perbuatanku, serta memohon ampun kepada-Mu; hanya Engkau yang mengampuni dosa.',
      source: 'Hisn al-Muslim 79 · Sahih al-Bukhari', url: 'https://sunnah.com/hisn:79'
    },
    {
      id: 'bismillah', title: 'Doa perlindungan', subtitle: 'Dengan nama Allah · tiga kali', repetitions: 3,
      arabic: 'بِسْمِ اللَّهِ الَّذِي لَا يَضُرُّ مَعَ اسْمِهِ شَيْءٌ فِي الْأَرْضِ وَلَا فِي السَّمَاءِ وَهُوَ السَّمِيعُ الْعَلِيمُ',
      latin: 'Bismillāhilladzī lā yaḍurru ma‘asmihī syai’un fil-arḍi wa lā fis-samā’i wa huwas-samī‘ul-‘alīm.',
      meaning: 'Dengan nama Allah; bersama nama-Nya tidak ada sesuatu di bumi maupun langit yang dapat mendatangkan bahaya. Dia Maha Mendengar lagi Maha Mengetahui.',
      source: 'Hisn al-Muslim 86 · Abu Dawud dan At-Tirmidzi', url: 'https://sunnah.com/hisn:86'
    }
  ];

  const PRAYER_NAMES = { subuh: 'Subuh', zuhur: 'Zuhur', asar: 'Asar', maghrib: 'Maghrib', isya: 'Isya' };
  // Bacaan dasar; susunan tampil dipilih oleh postPrayerReadings di bawah.
  const POST_PRAYER_BASE = [
    {
      id: 'subhanallah', title: 'Tasbih', subtitle: 'Maha Suci Allah', repetitions: 33,
      arabic: 'سُبْحَانَ اللَّهِ', latin: 'Subḥānallāh.', meaning: 'Maha Suci Allah.',
      source: 'Hisn al-Muslim 69 · Sahih Muslim', url: 'https://sunnah.com/hisn:69'
    },
    {
      id: 'alhamdulillah', title: 'Tahmid', subtitle: 'Segala puji bagi Allah', repetitions: 33,
      arabic: 'الْحَمْدُ لِلَّهِ', latin: 'Alḥamdulillāh.', meaning: 'Segala puji bagi Allah.',
      source: 'Hisn al-Muslim 69 · Sahih Muslim', url: 'https://sunnah.com/hisn:69'
    },
    {
      id: 'allahu-akbar', title: 'Takbir', subtitle: 'Allah Mahabesar', repetitions: 33,
      arabic: 'اللَّهُ أَكْبَرُ', latin: 'Allāhu akbar.', meaning: 'Allah Mahabesar.',
      source: 'Hisn al-Muslim 69 · Sahih Muslim', url: 'https://sunnah.com/hisn:69'
    }
  ];

  const POST_PRAYER_EXTRA = {
    id: 'tahlil-sepuluh', title: 'Tahlil tambahan', subtitle: 'Khusus Subuh dan Maghrib', repetitions: 10,
    arabic: 'لَا إِلَٰهَ إِلَّا اللَّهُ وَحْدَهُ لَا شَرِيكَ لَهُ لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ يُحْيِي وَيُمِيتُ وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ',
    latin: 'Lā ilāha illallāhu waḥdahū lā syarīka lah, lahul-mulku wa lahul-ḥamdu, yuḥyī wa yumīt, wa huwa ‘alā kulli syai’in qadīr.',
    meaning: 'Tiada Tuhan selain Allah semata. Milik-Nya kerajaan dan pujian; Dia menghidupkan, mematikan, dan Mahakuasa atas segala sesuatu.',
    source: 'Hisn al-Muslim 72 · At-Tirmidzi', url: 'https://sunnah.com/hisn:72'
  };

  // Pilihan ringkas dari susunan NU Online; bukan salinan wirid lengkap.
  const POST_PRAYER_NU = [
  {
    "id": "istighfar-nu",
    "title": "Istighfar",
    "subtitle": "Setelah salam",
    "repetitions": 3,
    "arabic": "أَسْتَغْفِرُ اللَّهَ الْعَظِيمَ",
    "latin": "Astaghfirullāhal-‘aẓīm.",
    "meaning": "Aku memohon ampun kepada Allah Yang Mahaagung."
  },
  {
    "id": "taubat-nu",
    "title": "Pengakuan dan tobat",
    "subtitle": "Lanjutan istighfar",
    "repetitions": 1,
    "arabic": "الَّذِي لَا إِلَهَ إِلَّا هُوَ الْحَيُّ الْقَيُّومُ وَأَتُوبُ إِلَيْهِ مِنْ جَمِيعِ الْمَعَاصِي وَالذُّنُوبِ وَلَا حَوْلَ وَلَا قُوَّةَ إِلَّا بِاللَّهِ الْعَلِيِّ الْعَظِيمِ",
    "latin": "Alladzī lā ilāha illā huwal-ḥayyul-qayyūm, wa atūbu ilaihi min jamī‘il-ma‘āṣī wadz-dzunūb, wa lā ḥaula wa lā quwwata illā billāhil-‘aliyyil-‘aẓīm.",
    "meaning": "Tiada Tuhan selain Dia, Yang Mahahidup dan terus mengurus makhluk-Nya. Aku bertobat kepada-Nya dari segala maksiat dan dosa. Daya dan kekuatan hanya dengan pertolongan Allah."
  },
  {
    "id": "perlindungan-neraka",
    "title": "Perlindungan dari neraka",
    "subtitle": "Subuh dan Maghrib",
    "repetitions": 7,
    "arabic": "اللَّهُمَّ أَجِرْنِي مِنَ النَّارِ",
    "latin": "Allāhumma ajirnī minan-nār.",
    "meaning": "Ya Allah, lindungilah aku dari api neraka."
  },
  {
    "id": "salam-nu",
    "title": "Doa keselamatan",
    "subtitle": "Allahumma Antas Salam",
    "repetitions": 1,
    "arabic": "اللَّهُمَّ أَنْتَ السَّلَامُ وَمِنْكَ السَّلَامُ وَإِلَيْكَ يَعُودُ السَّلَامُ فَحَيِّنَا رَبَّنَا بِالسَّلَامِ وَأَدْخِلْنَا الْجَنَّةَ دَارَ السَّلَامِ تَبَارَكْتَ رَبَّنَا وَتَعَالَيْتَ يَا ذَا الْجَلَالِ وَالْإِكْرَامِ",
    "latin": "Allāhumma antas-salām, wa minkas-salām, wa ilaika ya‘ūdus-salām. Faḥayyinā rabbanā bis-salām, wa adkhilnal-jannata dāras-salām. Tabārakta rabbanā wa ta‘ālaita yā dzal-jalāli wal-ikrām.",
    "meaning": "Ya Allah, keselamatan berasal dari-Mu dan kembali kepada-Mu. Hidupkan kami dalam keselamatan dan masukkan kami ke surga. Mahaberkah dan Mahaluhur Engkau, Pemilik keagungan dan kemuliaan."
  },
  {
    "id": "la-mania-nu",
    "title": "Doa memohon karunia",
    "subtitle": "Allahumma la mani‘a",
    "repetitions": 1,
    "arabic": "اللَّهُمَّ لَا مَانِعَ لِمَا أَعْطَيْتَ وَلَا مُعْطِيَ لِمَا مَنَعْتَ وَلَا رَادَّ لِمَا قَضَيْتَ وَلَا يَنْفَعُ ذَا الْجَدِّ مِنْكَ الْجَدُّ",
    "latin": "Allāhumma lā māni‘a limā a‘ṭait, wa lā mu‘ṭiya limā mana‘t, wa lā rādda limā qaḍait, wa lā yanfa‘u dzal-jaddi minkal-jadd.",
    "meaning": "Ya Allah, tak ada yang dapat menahan pemberian-Mu, memberi apa yang Engkau tahan, atau menolak ketetapan-Mu. Kekayaan tidak dapat menyelamatkan seseorang dari-Mu."
  },
  {
    "id": "ainni-nu",
    "title": "Memohon pertolongan beribadah",
    "subtitle": "Allahumma a‘inni",
    "repetitions": 1,
    "arabic": "اللَّهُمَّ أَعِنِّي عَلَى ذِكْرِكَ وَشُكْرِكَ وَحُسْنِ عِبَادَتِكَ",
    "latin": "Allāhumma a‘innī ‘alā dzikrika wa syukrika wa ḥusni ‘ibādatik.",
    "meaning": "Ya Allah, bantulah aku mengingat-Mu, bersyukur kepada-Mu, dan beribadah dengan baik kepada-Mu."
  },
  {
    "id": "fatihah-nu",
    "title": "Al-Fatihah",
    "subtitle": "Pembuka bacaan Al-Qur’an",
    "repetitions": 1,
    "arabic": "بِسْمِ اللَّهِ الرَّحْمَٰنِ الرَّحِيمِ ۝ الْحَمْدُ لِلَّهِ رَبِّ الْعَالَمِينَ ۝ الرَّحْمَٰنِ الرَّحِيمِ ۝ مَالِكِ يَوْمِ الدِّينِ ۝ إِيَّاكَ نَعْبُدُ وَإِيَّاكَ نَسْتَعِينُ ۝ اهْدِنَا الصِّرَاطَ الْمُسْتَقِيمَ ۝ صِرَاطَ الَّذِينَ أَنْعَمْتَ عَلَيْهِمْ غَيْرِ الْمَغْضُوبِ عَلَيْهِمْ وَلَا الضَّالِّينَ",
    "latin": "Bismillāhir-raḥmānir-raḥīm. Alḥamdu lillāhi rabbil-‘ālamīn. Ar-raḥmānir-raḥīm. Māliki yaumid-dīn. Iyyāka na‘budu wa iyyāka nasta‘īn. Ihdinaṣ-ṣirāṭal-mustaqīm. Ṣirāṭalladzīna an‘amta ‘alaihim, ghairil-maghḍūbi ‘alaihim wa laḍ-ḍāllīn.",
    "meaning": "Memuji Allah, Penguasa hari pembalasan, menyatakan ibadah dan permohonan pertolongan hanya kepada-Nya, serta memohon jalan yang lurus."
  },
  {
    "id": "takbir-penutup-nu",
    "title": "Takbir dan tahlil penutup",
    "subtitle": "Setelah takbir 33 kali",
    "repetitions": 1,
    "arabic": "اللَّهُ أَكْبَرُ كَبِيرًا وَالْحَمْدُ لِلَّهِ كَثِيرًا وَسُبْحَانَ اللَّهِ بُكْرَةً وَأَصِيلًا لَا إِلَهَ إِلَّا اللَّهُ وَحْدَهُ لَا شَرِيكَ لَهُ لَهُ الْمُلْكُ وَلَهُ الْحَمْدُ يُحْيِي وَيُمِيتُ وَهُوَ عَلَى كُلِّ شَيْءٍ قَدِيرٌ وَلَا حَوْلَ وَلَا قُوَّةَ إِلَّا بِاللَّهِ الْعَلِيِّ الْعَظِيمِ",
    "latin": "Allāhu akbaru kabīrā, walḥamdu lillāhi katsīrā, wa subḥānallāhi bukratan wa aṣīlā. Lā ilāha illallāhu waḥdahū lā syarīka lah, lahul-mulku wa lahul-ḥamdu, yuḥyī wa yumīt, wa huwa ‘alā kulli syai’in qadīr. Wa lā ḥaula wa lā quwwata illā billāhil-‘aliyyil-‘aẓīm.",
    "meaning": "Mengagungkan Allah, memperbanyak pujian dan tasbih, serta mengakui keesaan, kekuasaan, dan pertolongan-Nya."
  }
];
  const POST_PRAYER_SOURCES = { long: "https://islam.nu.or.id/shalat/ini-susunan-dzikir-dan-wirid-sesudah-shalat-maghrib-dan-subuh-6YhCe", short: "https://www.nu.or.id/syariah/ini-susunan-dzikir-dan-wirid-setelah-shalat-zuhur-ashar-dan-isya-hm3oo" };

  function postPrayerReadings(prayer) {
    const extended = prayer === 'subuh' || prayer === 'maghrib';
    const [istighfar, taubat, protection, salam, karunia, ibadah, fatihah, closing] = POST_PRAYER_NU;
    const readings = [istighfar, taubat];
    if (extended) readings.push(POST_PRAYER_EXTRA, protection);
    readings.push(salam);
    if (extended) {
      readings.push(fatihah, ...ADHKAR.slice(1, 4).map(item => ({ ...item, repetitions: 1 })), ADHKAR[0]);
    } else {
      readings.push(karunia, ibadah);
    }
    readings.push(...POST_PRAYER_BASE, closing);
    return readings.map(item => ({
      ...item, source: 'Susunan ringkas · NU Online',
      url: extended ? POST_PRAYER_SOURCES.long : POST_PRAYER_SOURCES.short
    }));
  }

  const adhkarState = {
    period: new Date().getHours() < 15 ? 'morning' : 'evening',
    progress: getStoredObject(ADHKAR_KEY, {})
  };

  function adhkarDate() {
    const today = new Date();
    return `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(today.getDate()).padStart(2, '0')}`;
  }

  function syncAdhkarDate() {
    const date = adhkarDate();
    if (adhkarState.progress.date !== date) {
      adhkarState.progress = { date, morning: {}, evening: {} };
      saveJSON(ADHKAR_KEY, adhkarState.progress);
    }
    for (const period of ['morning', 'evening']) {
      if (!adhkarState.progress[period] || typeof adhkarState.progress[period] !== 'object' || Array.isArray(adhkarState.progress[period])) {
        adhkarState.progress[period] = {};
      }
    }
  }

  function adhkarCount(item) {
    const raw = adhkarState.progress[adhkarState.period][item.id];
    return Number.isInteger(raw) ? clampNumber(raw, 0, item.repetitions) : 0;
  }

  function initAdhkar() {
    $$('.adhkar-tab').forEach(button => {
      button.addEventListener('click', () => {
        adhkarState.period = button.dataset.adhkarPeriod;
        renderAdhkar();
      });
    });
    $('#adhkarList').addEventListener('click', event => {
      const button = event.target.closest('[data-adhkar-count], [data-adhkar-undo]');
      if (!button) return;
      syncAdhkarDate();
      const item = ADHKAR.find(entry => entry.id === (button.dataset.adhkarCount || button.dataset.adhkarUndo));
      if (!item) return;
      const change = button.dataset.adhkarUndo ? -1 : 1;
      if (change > 0 && adhkarCount(item) >= item.repetitions) return;
      adhkarState.progress[adhkarState.period][item.id] = clampNumber(adhkarCount(item) + change, 0, item.repetitions);
      saveJSON(ADHKAR_KEY, adhkarState.progress);
      renderAdhkar();
      const keepUndo = adhkarCount(item) > 0 && (change < 0 || adhkarCount(item) === item.repetitions);
      const nextButton = $(`[data-adhkar-${keepUndo ? 'undo' : 'count'}="${item.id}"]`, $('#adhkarList'));
      if (nextButton && !nextButton.disabled) nextButton.focus({ preventScroll: true });
    });
    syncAdhkarDate();
    renderAdhkar();
  }

  function renderAdhkar() {
    syncAdhkarDate();
    const period = adhkarState.period;
    $$('.adhkar-tab').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.adhkarPeriod === period)));
    $('#adhkarPeriodLabel').textContent = `Dzikir ${period === 'morning' ? 'pagi' : 'petang'}`;
    const completed = ADHKAR.filter(item => adhkarCount(item) === item.repetitions).length;
    $('#adhkarProgressText').textContent = `${completed} dari ${ADHKAR.length} selesai`;
    $('#adhkarProgressBar').style.width = `${completed / ADHKAR.length * 100}%`;

    $('#adhkarList').innerHTML = ADHKAR.map((item, index) => readingCard(item, index, adhkarCount(item), 'adhkar', period)).join('');
  }

  function readingCard(item, index, count, kind, period) {
    const done = count === item.repetitions;
    const reading = item[period] || item;
    const title = item.id === 'day' ? `Doa memasuki ${period === 'morning' ? 'pagi' : 'petang'}` : item.title;
    return `<article class="adhkar-card${done ? ' is-complete' : ''}">
        <div class="adhkar-card-top">
          <div class="adhkar-card-title"><span class="adhkar-index">${String(index + 1).padStart(2, '0')}</span>
            <div><h3>${escapeHTML(title)}</h3><p>${escapeHTML(item.subtitle)}</p></div>
          </div>
          <span class="adhkar-repeat">${item.repetitions}× baca</span>
        </div>
        <p class="adhkar-arabic" lang="ar" dir="rtl">${escapeHTML(reading.arabic)}</p>
        <div class="adhkar-reading"><span>Latin</span><p>${escapeHTML(reading.latin)}</p></div>
        <div class="adhkar-reading adhkar-meaning"><span>Makna ringkas</span><p>${escapeHTML(reading.meaning)}</p></div>
        <div class="adhkar-card-bottom">
          <a href="${item.url}" target="_blank" rel="noopener noreferrer" aria-label="Buka sumber ${escapeHTML(title)}">${escapeHTML(item.source)} <span aria-hidden="true">↗</span></a>
          <div class="adhkar-actions">
            ${count ? `<button type="button" class="adhkar-undo-btn" data-${kind}-undo="${item.id}" aria-label="Batalkan satu hitungan ${escapeHTML(title)}">Urungkan</button>` : ''}
            <button type="button" class="adhkar-count-btn" data-${kind}-count="${item.id}" ${done ? 'disabled' : ''} aria-label="${done ? 'Selesai' : 'Tandai selesai satu bacaan'}: ${escapeHTML(title)}, ${count} dari ${item.repetitions}">${done ? '✓ Selesai' : `Sudah dibaca · ${count}/${item.repetitions}`}</button>
          </div>
        </div>
      </article>`;
  }

  // -------------------------
  // Bacaan setelah sholat fardu
  // -------------------------

  const postPrayerState = { prayer: 'subuh', progress: getStoredObject(POST_PRAYER_KEY, {}) };

  function syncPostPrayerDate() {
    const date = adhkarDate();
    if (postPrayerState.progress.date !== date) {
      postPrayerState.progress = { date, prayers: {} };
      saveJSON(POST_PRAYER_KEY, postPrayerState.progress);
    }
    if (!postPrayerState.progress.prayers || typeof postPrayerState.progress.prayers !== 'object' || Array.isArray(postPrayerState.progress.prayers)) {
      postPrayerState.progress.prayers = {};
    }
    for (const prayer of Object.keys(PRAYER_NAMES)) {
      const stored = postPrayerState.progress.prayers[prayer];
      if (!stored || typeof stored !== 'object' || Array.isArray(stored)) postPrayerState.progress.prayers[prayer] = {};
    }
  }

  function postPrayerCount(item) {
    const raw = postPrayerState.progress.prayers[postPrayerState.prayer][item.id];
    return Number.isInteger(raw) ? clampNumber(raw, 0, item.repetitions) : 0;
  }

  function initPostPrayer() {
    $$('.post-prayer-tab').forEach(button => button.addEventListener('click', () => {
      if (!Object.hasOwn(PRAYER_NAMES, button.dataset.prayerName)) return;
      postPrayerState.prayer = button.dataset.prayerName;
      renderPostPrayer();
    }));

    $('#postPrayerList').addEventListener('click', event => {
      const button = event.target.closest('[data-post-prayer-count], [data-post-prayer-undo]');
      if (!button) return;
      syncPostPrayerDate();
      const readings = postPrayerReadings(postPrayerState.prayer);
      const item = readings.find(entry => entry.id === (button.dataset.postPrayerCount || button.dataset.postPrayerUndo));
      if (!item) return;
      const change = button.dataset.postPrayerUndo ? -1 : 1;
      if (change > 0 && postPrayerCount(item) >= item.repetitions) return;
      postPrayerState.progress.prayers[postPrayerState.prayer][item.id] = clampNumber(postPrayerCount(item) + change, 0, item.repetitions);
      saveJSON(POST_PRAYER_KEY, postPrayerState.progress);
      renderPostPrayer();
      const keepUndo = postPrayerCount(item) > 0 && (change < 0 || postPrayerCount(item) === item.repetitions);
      const nextButton = $(`[data-post-prayer-${keepUndo ? 'undo' : 'count'}="${item.id}"]`, $('#postPrayerList'));
      if (nextButton && !nextButton.disabled) nextButton.focus({ preventScroll: true });
    });
    syncPostPrayerDate();
    renderPostPrayer();
  }

  function renderPostPrayer() {
    syncPostPrayerDate();
    const prayer = postPrayerState.prayer;
    const extended = prayer === 'subuh' || prayer === 'maghrib';
    const readings = postPrayerReadings(prayer);
    $$('.post-prayer-tab').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.prayerName === prayer)));
    $('#postPrayerLabel').textContent = `Setelah sholat ${PRAYER_NAMES[prayer]}`;
    $('#postPrayerHelper').textContent = extended
      ? 'Versi ringkas NU Online: tahlil 10× dan doa perlindungan 7× sebelum doa keselamatan; bacaan Al-Qur’an sebelum tasbih, tahmid, dan takbir.'
      : 'Versi ringkas NU Online untuk Zuhur, Asar, dan Isya, tanpa tambahan khusus Subuh/Maghrib.';
    const completed = readings.filter(item => postPrayerCount(item) === item.repetitions).length;
    $('#postPrayerProgressText').textContent = `${completed} dari ${readings.length} selesai`;
    $('#postPrayerProgressBar').style.width = `${completed / readings.length * 100}%`;
    $('#postPrayerList').innerHTML = readings.map((item, index) => readingCard(item, index, postPrayerCount(item), 'post-prayer')).join('');
  }

  // -------------------------
  // Tasbih
  // -------------------------

  function initTasbih() {
    const tasbih = state.tasbih;
    $('#dhikrSelect').value = ['Subhanallah', 'Alhamdulillah', 'Allahu Akbar', 'Astaghfirullah'].includes(tasbih.dhikr) ? tasbih.dhikr : 'custom';
    if ($('#dhikrSelect').value === 'custom') {
      $('#customDhikrWrap').classList.remove('hidden');
      $('#customDhikr').value = tasbih.dhikr || '';
    }
    $('#targetSelect').value = String([33, 99, 100, 0].includes(Number(tasbih.target)) ? tasbih.target : 33);
    tasbih.target = Number($('#targetSelect').value);
    tasbih.count = Number(tasbih.count) || 0;
    tasbih.vibration = tasbih.vibration !== false;

    $('#dhikrSelect').addEventListener('change', e => {
      const custom = e.target.value === 'custom';
      $('#customDhikrWrap').classList.toggle('hidden', !custom);
      tasbih.dhikr = custom ? ($('#customDhikr').value.trim() || 'Dzikir') : e.target.value;
      tasbih.count = 0;
      persistTasbih();
      renderTasbih();
      if (custom) $('#customDhikr').focus();
    });

    $('#customDhikr').addEventListener('input', e => {
      tasbih.dhikr = e.target.value.trim() || 'Dzikir';
      persistTasbih();
      renderTasbih();
    });

    $('#targetSelect').addEventListener('change', e => {
      tasbih.target = Number(e.target.value);
      tasbih.count = 0;
      persistTasbih();
      renderTasbih();
    });

    $('#tasbihButton').addEventListener('click', incrementTasbih);
    $('#resetTasbih').addEventListener('click', () => {
      tasbih.count = 0;
      persistTasbih();
      renderTasbih();
      showToast('Hitungan direset.');
    });

    $('#vibrationToggle').addEventListener('click', () => {
      tasbih.vibration = !tasbih.vibration;
      persistTasbih();
      renderTasbih();
    });

    renderTasbih();
  }

  function incrementTasbih() {
    const t = state.tasbih;
    t.count += 1;

    if (t.vibration && navigator.vibrate) navigator.vibrate(18);

    if (t.target > 0 && t.count >= t.target) {
      renderTasbih();
      if (t.vibration && navigator.vibrate) setTimeout(() => navigator.vibrate([35, 45, 35]), 40);
      showToast(`Target ${t.target} tercapai. Hitungan dimulai kembali.`);
      setTimeout(() => {
        t.count = 0;
        persistTasbih();
        renderTasbih();
      }, 650);
    } else {
      persistTasbih();
      renderTasbih();
    }
  }

  function renderTasbih() {
    const t = state.tasbih;
    $('#tasbihCount').textContent = t.count;
    $('#dhikrName').textContent = t.dhikr || 'Dzikir';
    $('#targetProgress').textContent = t.target > 0 ? `${t.count} dari ${t.target}` : `${t.count} hitungan · tanpa target`;
    $('#vibrationLabel').textContent = t.vibration ? 'Getar aktif' : 'Getar mati';
    $('#vibrationToggle').setAttribute('aria-pressed', String(t.vibration));

    const progress = t.target > 0 ? Math.min(100, (t.count / t.target) * 100) : 0;
    $('#progressRing').style.strokeDashoffset = String(100 - progress);
  }

  function persistTasbih() {
    saveJSON(TASBIH_KEY, state.tasbih);
  }

  // -------------------------
  // Helpers
  // -------------------------

  async function fetchJSON(url, timeout = 12000) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeout);
    try {
      const res = await fetch(url, { signal: controller.signal, headers: { 'Accept': 'application/json' } });
      if (!res.ok) throw new Error(`Layanan merespons ${res.status}.`);
      return await res.json();
    } catch (err) {
      if (err.name === 'AbortError') throw new Error('Permintaan terlalu lama. Silakan coba lagi.');
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  function formatApiDate(date) {
    const dd = String(date.getDate()).padStart(2, '0');
    const mm = String(date.getMonth() + 1).padStart(2, '0');
    return `${dd}-${mm}-${date.getFullYear()}`;
  }

  function formatHijriIndonesian(hijri) {
    const months = {
      1: 'Muharram', 2: 'Safar', 3: 'Rabiul Awal', 4: 'Rabiul Akhir',
      5: 'Jumadil Awal', 6: 'Jumadil Akhir', 7: 'Rajab', 8: 'Syakban',
      9: 'Ramadan', 10: 'Syawal', 11: 'Zulkaidah', 12: 'Zulhijah'
    };
    const monthNumber = Number(hijri?.month?.number);
    const monthName = months[monthNumber] || hijri?.month?.en || '';
    return `${hijri?.day || ''} ${monthName} ${hijri?.year || ''} H`.replace(/\s+/g, ' ').trim();
  }

  function formatIndonesianDate(apiDate) {
    if (!apiDate) return new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
    const [d, m, y] = apiDate.split('-').map(Number);
    const date = new Date(y, m - 1, d, 12, 0, 0);
    return new Intl.DateTimeFormat('id-ID', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(date);
  }

  function getTimePartsInZone(timeZone) {
    try {
      const parts = new Intl.DateTimeFormat('en-GB', {
        timeZone, hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit'
      }).formatToParts(new Date());
      const map = Object.fromEntries(parts.filter(p => p.type !== 'literal').map(p => [p.type, Number(p.value)]));
      return { hour: map.hour === 24 ? 0 : map.hour, minute: map.minute, second: map.second };
    } catch (_) {
      const d = new Date();
      return { hour: d.getHours(), minute: d.getMinutes(), second: d.getSeconds() };
    }
  }

  function cleanTime(value = '') {
    return String(value).match(/\d{1,2}:\d{2}/)?.[0]?.padStart(5, '0') || '--:--';
  }

  function hhmmToSeconds(hhmm) {
    const [hours, minutes] = hhmm.split(':').map(Number);
    return hours * 3600 + minutes * 60;
  }
  function secondsToClock(total) {
    total = Math.max(0, Math.floor(total));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return [h, m, s].map(n => String(n).padStart(2, '0')).join(':');
  }

  function normalizeText(value = '') {
    return String(value).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
  }

  function makeSearchVariants(value = '') {
    const base = normalizeText(value);
    if (!base) return [];

    // Buat pencarian toleran terhadap spasi, tanda hubung, apostrof,
    // dan beberapa variasi transliterasi yang umum dipakai di Indonesia.
    const compact = base
      .replace(/[’'`´-]/g, '')
      .replace(/\s+/g, '')
      .replace(/[^a-z0-9\u0600-\u06ff]/g, '');

    const phonetic = compact
      .replace(/sy/g, 's')
      .replace(/sh/g, 's')
      .replace(/ts/g, 's')
      .replace(/dz/g, 'z')
      .replace(/dh/g, 'd')
      .replace(/th/g, 't')
      .replace(/kh/g, 'k')
      .replace(/gh/g, 'g')
      .replace(/aa/g, 'a')
      .replace(/ii/g, 'i')
      .replace(/uu/g, 'u');

    return [...new Set([compact, phonetic].filter(Boolean))];
  }

  function sanitizeText(value, fallback = '') {
    const text = String(value ?? '').replace(/[\u0000-\u001F\u007F]/g, '').trim();
    return text ? text.slice(0, 500) : fallback;
  }

  function normalizeSettings(raw = {}) {
    // Privacy-first default: load a city schedule without opening the browser
    // location permission prompt. Device mode is entered only by a user click.
    const safe = { prayerMode: 'city', city: DEFAULT_CITY };
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return safe;
    if (raw.prayerMode === 'city' || raw.prayerMode === 'device') safe.prayerMode = raw.prayerMode;
    const nextCity = sanitizeText(raw.city, DEFAULT_CITY);
    safe.city = nextCity || DEFAULT_CITY;
    return safe;
  }

  function normalizeTasbih(raw = {}) {
    const safe = { count: 0, dhikr: 'Subhanallah', target: 33, vibration: true };
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return safe;
    safe.count = clampNumber(Number(raw.count) || 0, 0, 999999);
    safe.dhikr = sanitizeText(raw.dhikr, 'Subhanallah').slice(0, 80) || 'Subhanallah';
    safe.target = [0, 33, 99, 100].includes(Number(raw.target)) ? Number(raw.target) : 33;
    safe.vibration = raw.vibration !== false;
    return safe;
  }

  function clampNumber(value, min, max) {
    if (!Number.isFinite(value)) return min;
    return Math.min(Math.max(value, min), max);
  }

  function escapeHTML(value = '') {
    return String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
  }

  function loadJSON(key, fallback) {
    try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; }
    catch (_) { return fallback; }
  }

  function getStoredObject(key, fallback) {
    const value = loadJSON(key, fallback);
    return value && typeof value === 'object' && !Array.isArray(value) ? value : fallback;
  }

  function saveJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (_) {
      return false;
    }
  }

  let toastTimer;
  function showToast(message) {
    const toast = $('#toast');
    toast.textContent = sanitizeText(message, '');
    toast.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => toast.classList.add('hidden'), 3200);
  }
})();

