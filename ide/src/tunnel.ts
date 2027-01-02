import type { OpenTunnelProvisionStage } from '@opentunnel/client';

const stages: Record<OpenTunnelProvisionStage, string> = {
    'creating-tunnel': 'Registering tunnel',
    'checking-certificate': 'Checking TLS certificate',
    'generating-key': 'Tunnel registered. Generating key',
    'generating-csr': 'Preparing certificate request',
    'requesting-certificate': 'Requesting TLS certificate',
    'resuming-certificate': 'Resuming certificate request',
    'waiting-certificate': 'Waiting for TLS certificate',
    'saving-identity': 'Certificate issued. Saving tunnel identity',
    ready: 'TLS certificate ready'
};

export async function connectTunnel(profile: string, routes: Record<string, string>, progress: (status: 'connecting' | 'provisioning') => void) {
    const { create } = await import('@opentunnel/client');
    const { tunnel } = create();
    const saved = await tunnel.get({ profile });
    if (!saved || saved.certificateExpiry.getTime() <= Date.now()) {
        progress('provisioning');
        let previous: OpenTunnelProvisionStage | undefined;
        let started = Date.now();
        let reported = 0;
        await tunnel.ensure({
            profile,
            onProgress(stage) {
                const now = Date.now();
                if (stage !== previous) {
                    previous = stage;
                    started = now;
                } else if (now - reported < 15000) return;
                reported = now;
                const elapsed = Math.floor((now - started) / 1000);
                console.log(`${stages[stage]}${elapsed ? ` (${Math.floor(elapsed / 60)}m ${elapsed % 60}s)` : ''}`);
            }
        });
    } else {
        console.log('Using saved OpenTunnel identity.');
    }
    progress('connecting');
    console.log('Connecting to OpenTunnel…');
    return tunnel.connect({
        profile, routes,
        onEvent(event) {
            if (event.type === 'reconnecting') console.log(`Reconnecting to OpenTunnel in ${Math.ceil(event.delayMs / 1000)}s…`);
            if (event.type === 'route-conflict') console.error('Another tunnel is using this route. Retrying…');
        }
    });
}
