/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { decodeHex, encodeHex, VSBuffer } from '@vswork/core/common/buffer.js';
import { isEqualAuthority } from '@vswork/core/common/resources.js';
/**
 * Canonicalizes a hex-encoded Remote - SSH authority that encodes a plain lowercase host
 * name with no user or port (e.g. `ssh-remote+<hex({"hostName":"mybox"})>` → `ssh-remote+mybox`).
 * Never equates explicit and omitted ports or case-folds mixed-case host aliases.
 */
export function canonicalizeSSHRemoteAuthority(authority: string): string | undefined {
    if (!authority.startsWith('ssh-remote+')) {
        return undefined;
    }
    const rawHost = authority.slice('ssh-remote+'.length);
    if (!/^[0-9a-f]+$/i.test(rawHost) || rawHost.length % 2 !== 0) {
        return undefined;
    }
    const parsed = parseSSHRemoteAuthority(authority);
    if (!parsed || parsed.user !== undefined || parsed.port !== undefined) {
        return undefined;
    }
    const canonical = `ssh-remote+${sshAuthorityString(parsed)}`;
    return isEqualAuthority(canonical, authority) ? undefined : canonical;
}

/**
 * Returns the hex-encoded JSON equivalent of a plain lowercase Remote - SSH authority
 * with no user or port (e.g. `ssh-remote+mybox` → `ssh-remote+<hex({"hostName":"mybox"})>`),
 * or `undefined` when no syntactic alternate exists.
 */
export function getAlternateSSHRemoteAuthority(authority: string): string | undefined {
    if (!authority.startsWith('ssh-remote+')) {
        return undefined;
    }
    const rawHost = authority.slice('ssh-remote+'.length);
    if (!rawHost || rawHost.toLowerCase() !== rawHost || /[/\\+@:\s]/.test(rawHost)) {
        return undefined;
    }
    // Do not double-encode an authority that is already hex-encoded JSON.
    const parsed = parseSSHRemoteAuthority(authority);
    if (!parsed || parsed.user !== undefined || parsed.port !== undefined || parsed.hostName !== rawHost) {
        return undefined;
    }
    const encoded = `ssh-remote+${encodeHex(VSBuffer.fromString(JSON.stringify({ hostName: rawHost })))}`;
    return isEqualAuthority(encoded, authority) ? undefined : encoded;
}

/**
 * Encodes an SSH host into the authority string of the Remote - SSH extension, mirroring its
 * `HostInfo.toAuthorityString`. The string identifies the remote, e.g. for recently opened folders.
 * An SSH config alias is passed as the host name without user or port.
 */
export function sshAuthorityString(host: {
    readonly hostName: string;
    readonly user?: string;
    readonly port?: number;
}): string {
    const hostName = host.hostName;
    if (!host.user && !host.port && hostName.toLowerCase() === hostName && !/[/\\+]/.test(hostName)) {
        return hostName;
    }

    const obj: Record<string, string | number> = { hostName };
    if (host.user) {
        obj.user = host.user;
    }
    if (host.port) {
        obj.port = host.port;
    }

    const json = JSON.stringify(obj);
    return encodeHex(VSBuffer.fromString(json));
}

interface ISSHRemoteAuthority {
    readonly hostName: string;
    readonly user?: string;
    readonly port?: number;
}

/** Parses the plain or hex-encoded authority used by Remote - SSH. */
function parseSSHRemoteAuthority(remoteAuthority: string): ISSHRemoteAuthority | undefined {
    if (!remoteAuthority.startsWith('ssh-remote+')) {
        return undefined;
    }
    const host = remoteAuthority.slice('ssh-remote+'.length);
    return host ? (readSSHAuthorityObject(host) ?? parseSSHHostString(host)) : undefined;
}

function readSSHAuthorityObject(host: string): ISSHRemoteAuthority | undefined {
    try {
        const value: unknown = JSON.parse(decodeHex(host).toString());
        if (
            !value ||
            typeof value !== 'object' ||
            !('hostName' in value) ||
            typeof value.hostName !== 'string' ||
            !value.hostName
        ) {
            return undefined;
        }
        return {
            hostName: value.hostName,
            user: 'user' in value && typeof value.user === 'string' && value.user ? value.user : undefined,
            port: 'port' in value && typeof value.port === 'number' ? value.port : undefined
        };
    } catch {
        // Plain host names are not hex-encoded JSON.
        return undefined;
    }
}

/** Mirrors `HostInfo.fromString` of Remote - SSH. An address with more than one colon is an IPv6 address. */
function parseSSHHostString(host: string): ISSHRemoteAuthority {
    const { user, address = host } = /^(?:(?<user>.*)@)?(?<address>.+?)$/.exec(host)?.groups ?? {};
    const toPort = (port: string | undefined) => (port ? parseInt(port, 10) : undefined);
    const bracketed = /^\[(?<hostName>.+?)\](?::(?<port>\d+))?$/.exec(address)?.groups;
    if (bracketed) {
        return { hostName: bracketed.hostName, user: user || undefined, port: toPort(bracketed.port) };
    }
    if (address.indexOf(':') !== address.lastIndexOf(':')) {
        return { hostName: address, user: user || undefined };
    }
    const withPort = /^(?<hostName>.+?)(?::(?<port>\d+))?$/.exec(address)?.groups;
    return { hostName: withPort?.hostName ?? address, user: user || undefined, port: toPort(withPort?.port) };
}
