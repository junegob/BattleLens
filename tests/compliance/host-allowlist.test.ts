import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { readText, stripRustTestModules, walkFiles } from './helpers';

const ALLOWED_HOSTS = new Set([
  'play.pokemonshowdown.com',
  'pokemonshowdown.com',
  'sim3.psim.us',
  'localhost',
  '127.0.0.1',
  '::1',
  '[::1]',
]);

function hostsInText(text: string): Array<{ raw: string; host: string }> {
  const urls = text.match(/(?:https?|wss?):\/\/[^\s"'`<>)}\]]+/gi) ?? [];
  const out: Array<{ raw: string; host: string }> = [];
  for (const raw of urls) {
    try {
      const url = new URL(raw.replace(/[.,;:]+$/u, ''));
      out.push({ raw, host: url.hostname.toLowerCase() });
    } catch {
      // Non-URL text (template placeholder) is checked by the raw host scan below.
    }
  }
  return out;
}

describe('compliance: host allowlist and network confinement (FR-043, SC-008)', () => {
  it('contains no non-Showdown host URLs in app, coach, teambuilder, or desktop source', () => {
    const files = [
      ...walkFiles(resolve('app/src'), ['.ts', '.tsx', '.js']),
      ...walkFiles(resolve('coach/src'), ['.ts', '.tsx', '.js']),
      ...walkFiles(resolve('teambuilder/src'), ['.ts', '.tsx', '.js']),
      ...walkFiles(resolve('desktop/src'), ['.rs']),
    ];
    const findings: string[] = [];
    for (const file of files) {
      const raw = readText(file);
      const text = file.endsWith('.rs') ? stripRustTestModules(raw) : raw;
      for (const url of hostsInText(text)) {
        if (!ALLOWED_HOSTS.has(url.host)) findings.push(`${file}: ${url.raw}`);
      }
    }
    expect(findings).toEqual([]);
  });

  it('uses no direct browser network APIs in app/coach/teambuilder source (Rust bridge only)', () => {
    const files = [
      ...walkFiles(resolve('app/src'), ['.ts', '.tsx', '.js']),
      ...walkFiles(resolve('coach/src'), ['.ts', '.tsx', '.js']),
      ...walkFiles(resolve('teambuilder/src'), ['.ts', '.tsx', '.js']),
    ];
    const findings: string[] = [];
    for (const file of files) {
      const source = readText(file)
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .split('\n')
        .filter((line) => !line.trim().startsWith('//'))
        .join('\n');
      if (/\bnew\s+WebSocket\s*\(/.test(source)) findings.push(`${file}: new WebSocket`);
      if (/\bfetch\s*\(/.test(source)) findings.push(`${file}: fetch()`);
      if (/\bXMLHttpRequest\b/.test(source)) findings.push(`${file}: XMLHttpRequest`);
      if (
        /https?:\/\/(?!play\.pokemonshowdown\.com|pokemonshowdown\.com|sim3\.psim\.us|localhost|127\.0\.0\.1)/.test(
          source,
        )
      ) {
        findings.push(`${file}: non-Showdown remote URL`);
      }
    }
    expect(findings).toEqual([]);
  });

  it('configures Tauri dev/build hooks to run the app build from the app package directory', () => {
    const config = JSON.parse(readText(resolve('desktop/tauri.conf.json'))) as {
      build: {
        beforeDevCommand?: { script?: string; cwd?: string } | string;
        beforeBuildCommand?: { script?: string; cwd?: string } | string;
        frontendDist?: string;
      };
    };
    expect(config.build.beforeDevCommand).toEqual({ script: 'pnpm build', cwd: '../app' });
    expect(config.build.beforeBuildCommand).toEqual({ script: 'pnpm build', cwd: '../app' });
    expect(config.build.frontendDist).toBe('../app/dist');
  });

  it('confines the WebView CSP to local assets plus official Showdown image hosts', () => {
    const config = JSON.parse(readText(resolve('desktop/tauri.conf.json'))) as {
      app: { security: { csp: string } };
    };
    const csp = config.app.security.csp;
    const directives = new Map<string, string>();
    for (const part of csp.split(';')) {
      const trimmed = part.trim();
      if (!trimmed) continue;
      const [name, ...values] = trimmed.split(/\s+/u);
      directives.set(name!, values.join(' '));
    }
    expect(directives.get('default-src')).toBe("'self'");
    expect(directives.get('script-src')).toBe("'self'");
    expect(directives.get('style-src')).toBe("'self'");
    expect(directives.get('frame-src')).toBe("'self'");
    expect(directives.get('object-src')).toBe("'none'");
    expect(directives.get('base-uri')).toBe("'none'");
    expect(directives.get('form-action')).toBe("'none'");
    expect(directives.get('connect-src')).toBe('ipc: http://ipc.localhost');
    const imgSources = (directives.get('img-src') ?? '').split(/\s+/u);
    const localImageSources = imgSources.filter((value) => value === "'self'" || value === 'blob:');
    const remoteHosts = imgSources.filter((value) => value !== "'self'" && value !== 'blob:');
    expect(localImageSources).toEqual(["'self'", 'blob:']);
    expect(remoteHosts).toEqual([
      'https://play.pokemonshowdown.com',
      'https://pokemonshowdown.com',
    ]);
    for (const source of [
      directives.get('script-src'),
      directives.get('style-src'),
      directives.get('frame-src'),
    ]) {
      expect(source).not.toMatch(/https?:\/\//);
    }
  });

  it('validates sprite cache URLs against the official Showdown image host before downloading', () => {
    const sprites = stripRustTestModules(readText(resolve('desktop/src/commands/sprites.rs')));
    expect(sprites).toContain('const SPRITE_HOST: &str = "play.pokemonshowdown.com"');
    expect(sprites).toContain('const SPRITE_PATH_PREFIX: &str = "/sprites/"');
    expect(sprites).toContain('parsed.scheme() != "https"');
    expect(sprites).toContain('redirect(reqwest::redirect::Policy::none())');
    expect(sprites).toContain('MAX_SPRITE_BYTES');
    expect(sprites).toContain('sprite-cache');
  });

  it('confines Tauri capabilities to the documented window/event/update permissions only', () => {
    const capability = JSON.parse(readText(resolve('desktop/capabilities/default.json'))) as {
      windows: string[];
      permissions: string[];
    };
    expect(capability.windows).toEqual(['main']);
    expect(capability.permissions).toEqual([
      'core:event:allow-listen',
      'core:event:allow-unlisten',
      'core:window:allow-destroy',
      'core:window:allow-request-user-attention',
      'deep-link:default',
      'updater:default',
      'process:allow-restart',
    ]);
  });

  it('configures signed GitHub Releases in-app updates without remote WebView access', () => {
    const config = JSON.parse(readText(resolve('desktop/tauri.conf.json'))) as {
      bundle: { createUpdaterArtifacts?: boolean };
      plugins: {
        updater: {
          pubkey?: string;
          endpoints?: string[];
          windows?: { installMode?: string };
        };
      };
    };
    expect(config.bundle.createUpdaterArtifacts).toBe(true);
    expect(config.plugins.updater.endpoints).toEqual([
      'https://github.com/junegob/BattleLens/releases/latest/download/latest.json',
    ]);
    expect(config.plugins.updater.windows?.installMode).toBe('passive');
    expect(config.plugins.updater.pubkey).toMatch(/^[A-Za-z0-9+/=]{100,}$/u);
    expect(config.plugins.updater.pubkey).not.toMatch(/PRIVATE KEY|untrusted comment/iu);

    const main = stripRustTestModules(readText(resolve('desktop/src/main.rs')));
    expect(main).toContain('tauri_plugin_updater::Builder::new().build()');
    expect(main).toContain('tauri_plugin_process::init()');
    expect(main).toContain('tauri_plugin_single_instance::init');
    expect(main).toContain('tauri_plugin_deep_link::init()');
    expect(main).toContain('register_all()');
    const deepLinkConfig = (config.plugins as Record<string, unknown>)['deep-link'] as
      { desktop?: { schemes?: string[] } } | undefined;
    expect(deepLinkConfig?.desktop?.schemes).toEqual(['battlelens']);

    const updaterSource = readText(resolve('app/src/state/updater.ts'));
    expect(updaterSource).toContain("import('@tauri-apps/plugin-updater')");
    expect(updaterSource).toContain("import('@tauri-apps/plugin-process')");
    expect(updaterSource).not.toMatch(/\bfetch\s*\(|new\s+WebSocket\s*\(|XMLHttpRequest/);
  });

  it('validates desktop WebSocket, login, and external link targets against the allowlist', () => {
    const ws = stripRustTestModules(readText(resolve('desktop/src/commands/ws.rs')));
    expect(ws).toContain('host == "sim3.psim.us"');
    expect(ws).toContain('host == "play.pokemonshowdown.com"');
    expect(ws).toContain('"host_not_allowed"');
    expect(ws).toContain('fn validate_ws_url');
    expect(ws).not.toMatch(/host\s*==\s*"[^"]*(?:evil|example|discord|telemetry)/i);

    const login = stripRustTestModules(readText(resolve('desktop/src/commands/login.rs')));
    expect(login).toContain('https://play.pokemonshowdown.com/api/login');
    expect(login).toContain('is_loopback_host');
    expect(login).toContain('host_not_allowed');
    const loginUrls = hostsInText(login).map((entry) => entry.host);
    expect(new Set(loginUrls)).toEqual(new Set(['play.pokemonshowdown.com']));

    const links = stripRustTestModules(readText(resolve('desktop/src/commands/links.rs')));
    expect(links).toContain('url.host_str() != Some("pokemonshowdown.com")');
    expect(links).toContain('path == "/rules"');
    expect(links).toContain('path == "/account"');
    expect(links).toContain('url.scheme() != "https"');
    expect(links).toContain('target_os = "linux"');
    expect(links).toContain('"xdg-open"');

    const cargo = readText(resolve('desktop/Cargo.toml'));
    expect(cargo).toContain('tauri-plugin-deep-link = "2"');
    expect(cargo).toContain(
      'tauri-plugin-single-instance = { version = "2", features = ["deep-link"] }',
    );
    expect(cargo).toContain('target_os = "windows"');
    expect(cargo).toContain('features = ["windows-native"]');
    expect(cargo).toContain('target_os = "linux"');
    expect(cargo).toContain('features = ["linux-native-sync-persistent", "crypto-rust"]');
  });

  it('keeps the app official endpoint defaults and local loopback validation', () => {
    const session = readText(resolve('app/src/state/session.ts'));
    expect(session).toContain("OFFICIAL_WS_URL = 'wss://sim3.psim.us/showdown/websocket'");
    expect(session).toContain("OFFICIAL_LOGIN_URL = 'https://play.pokemonshowdown.com/api/login'");
    const settingsAbout = readText(resolve('app/src/screens/SettingsAbout.tsx'));
    expect(settingsAbout).toContain("normalized === 'localhost'");
    expect(settingsAbout).toContain("normalized === '127.0.0.1'");
    expect(settingsAbout).toContain("'https://pokemonshowdown.com/rules'");
    expect(settingsAbout).toContain("'https://pokemonshowdown.com/account'");
    expect(settingsAbout).not.toMatch(/window\.open|<a\s+href=/i);
  });

  it('declares no telemetry or analytics and pins only the official Tauri updater and process plugins', () => {
    const packages = [
      'package.json',
      'app/package.json',
      'coach/package.json',
      'teambuilder/package.json',
    ];
    const forbidden =
      /(sentry|segment|mixpanel|amplitude|posthog|google-analytics|ga4|datadog|newrelic|bugsnag|telemetry|tray-icon)/i;
    for (const path of packages) {
      const pkg = JSON.parse(readFileSync(resolve(path), 'utf8')) as {
        dependencies?: Record<string, string>;
        devDependencies?: Record<string, string>;
      };
      const names = [
        ...Object.keys(pkg.dependencies ?? {}),
        ...Object.keys(pkg.devDependencies ?? {}),
      ];
      for (const name of names) {
        expect(forbidden.test(name), `${path} dependency ${name}`).toBe(false);
      }
    }

    const appPkg = JSON.parse(readText(resolve('app/package.json'))) as {
      dependencies?: Record<string, string>;
    };
    expect(appPkg.dependencies?.['@tauri-apps/plugin-updater']).toMatch(/^\d+\.\d+\.\d+$/u);
    expect(appPkg.dependencies?.['@tauri-apps/plugin-process']).toMatch(/^\d+\.\d+\.\d+$/u);

    const cargo = readText(resolve('desktop/Cargo.toml'));
    expect(cargo).toMatch(/^tauri-plugin-updater = "\d+"$/mu);
    expect(cargo).toMatch(/^tauri-plugin-process = "\d+"$/mu);
  });
});
