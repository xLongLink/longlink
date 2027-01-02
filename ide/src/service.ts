import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, join } from 'node:path';

const mac = process.platform === 'darwin';
const label = 'dev.longlink.workstation';
const directory = join(homedir(), mac ? 'Library/LaunchAgents' : '.config/systemd/user');
const file = join(directory, mac ? `${label}.plist` : 'longlink.service');

function run(...args: string[]) {
    const result = Bun.spawnSync(args, { stdout: 'inherit', stderr: 'inherit' });
    if (!result.success) throw new Error(`${args[0]} failed. Run longlink daemon in the foreground instead.`);
}

export function service(action: 'start' | 'stop' | 'status') {
    const domain = `gui/${process.getuid?.()}`;
    if (action === 'status') {
        if (mac) run('launchctl', 'print', `${domain}/${label}`);
        else run('systemctl', '--user', 'status', 'longlink.service');
        return;
    }
    if (action === 'stop') {
        if (!existsSync(file)) return;
        if (mac) run('launchctl', 'bootout', `${domain}/${label}`);
        else run('systemctl', '--user', 'disable', '--now', 'longlink.service');
        rmSync(file, { force: true });
        return;
    }
    mkdirSync(directory, { recursive: true });
    const executable = process.execPath;
    if (basename(executable) !== 'longlink') throw new Error('Start the service with the installed longlink binary.');
    const path = process.env.PATH ?? '/usr/bin:/bin';
    if (mac) {
        writeFileSync(file, `<plist version="1.0"><dict>
<key>Label</key><string>${label}</string>
<key>ProgramArguments</key><array><string>${Bun.escapeHTML(executable)}</string><string>daemon</string></array>
<key>EnvironmentVariables</key><dict><key>PATH</key><string>${Bun.escapeHTML(path)}</string></dict>
<key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
<key>RunAtLoad</key><true/>
</dict></plist>`, { mode: 0o600 });
        run('launchctl', 'bootstrap', domain, file);
        return;
    }
    const quote = (value: string) => JSON.stringify(value.replaceAll('%', '%%'));
    writeFileSync(file, `[Unit]
Description=LongLink workstation
[Service]
Environment=${quote(`PATH=${path}`)}
ExecStart=${quote(executable.replaceAll('$', '$$$$'))} daemon
Restart=on-failure
RestartSec=10
[Install]
WantedBy=default.target
`, { mode: 0o600 });
    run('systemctl', '--user', 'daemon-reload');
    run('systemctl', '--user', 'enable', '--now', 'longlink.service');
}
