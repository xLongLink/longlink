/*---------------------------------------------------------------------------------------------
 *  Copyright (c) Microsoft Corporation. All rights reserved.
 *  Licensed under the MIT License. See License.txt in the project root for license information.
 *--------------------------------------------------------------------------------------------*/

import { localize } from '@/vs/nls.js';
import { Lazy } from '@/vs/base/common/lazy.js';
import { language, LANGUAGE_DEFAULT } from '@/vs/base/common/platform.js';

const minute = 60;
const hour = minute * 60;
const day = hour * 24;

export function getExpirationTime(expiresIn: number | undefined, now = Date.now()): number | undefined {
    return expiresIn === undefined ? undefined : now + expiresIn * 1000;
}

export function isExpired(expiresAt: number | undefined, now = Date.now()): boolean {
    return expiresAt !== undefined && expiresAt <= now;
}

export function getRemainingTimeInSeconds(expiresAt: number | undefined, now = Date.now()): number | undefined {
    if (expiresAt === undefined) {
        return undefined;
    }
    const remaining = Math.ceil((expiresAt - now) / 1000);
    return remaining > 0 ? remaining : undefined;
}

function lazyIntl<T>(locales: Intl.LocalesArgument, create: (locales: Intl.LocalesArgument) => T): Lazy<T> {
    return new Lazy(() => {
        try {
            return create(locales);
        } catch {
            return create(undefined);
        }
    });
}

export const safeIntl = {
    DateTimeFormat(locales?: Intl.LocalesArgument, options?: Intl.DateTimeFormatOptions): Lazy<Intl.DateTimeFormat> {
        return lazyIntl(locales, (locale) => new Intl.DateTimeFormat(locale, options));
    },
    Collator(locales?: Intl.LocalesArgument, options?: Intl.CollatorOptions): Lazy<Intl.Collator> {
        return lazyIntl(locales, (locale) => new Intl.Collator(locale, options));
    },
    Segmenter(locales?: Intl.LocalesArgument, options?: Intl.SegmenterOptions): Lazy<Intl.Segmenter> {
        return lazyIntl(locales, (locale) => new Intl.Segmenter(locale, options));
    },
    Locale(tag: Intl.Locale | string, options?: Intl.LocaleOptions): Lazy<Intl.Locale> {
        return new Lazy(() => {
            try {
                return new Intl.Locale(tag, options);
            } catch {
                return new Intl.Locale(LANGUAGE_DEFAULT, options);
            }
        });
    },
    NumberFormat(locales?: Intl.LocalesArgument, options?: Intl.NumberFormatOptions): Lazy<Intl.NumberFormat> {
        return lazyIntl(locales, (locale) => new Intl.NumberFormat(locale, options));
    }
};

const relativeUnits = [
    ['year', 365 * day, 'yr'],
    ['month', 30 * day, 'mo'],
    ['week', 7 * day, 'wk'],
    ['day', day, 'day'],
    ['hour', hour, 'hr'],
    ['minute', minute, 'min']
] as const;

const locale = safeIntl.Locale(language);
const relativeTime = new Lazy(() => new Intl.RelativeTimeFormat(locale.value));
const unitFormats = new Map<string, Intl.NumberFormat>();

export function fromNow(
    date: number | Date,
    appendAgoLabel?: boolean,
    useFullTimeWords?: boolean,
    disallowNow?: boolean
): string {
    const elapsed = Math.round((Date.now() - Number(date)) / 1000);
    if (!Number.isFinite(elapsed)) {
        return localize('date.fromNow.unknown', 'unknown');
    }
    const future = elapsed < -30;
    const seconds = future ? -elapsed : elapsed;
    if (!disallowNow && seconds < 30) {
        return localize('date.fromNow.now', 'now');
    }

    const [unit, scale, abbreviation] = relativeUnits.find(([, size]) => seconds >= size) ?? ['second', 1, 'sec'];
    const value = Math.round(seconds / scale);
    // The editor uses plural abbreviations such as "2 hrs" instead of Intl's "2 hr.".
    if (!useFullTimeWords && locale.value.language === 'en') {
        const label = `${value} ${abbreviation}${value === 1 ? '' : 's'}`;
        if (future) {
            return localize('date.fromNow.in', 'in {0}', label);
        }
        return appendAgoLabel ? localize('date.fromNow.ago', '{0} ago', label) : label;
    }
    if (future || appendAgoLabel) {
        return relativeTime.value.format(future ? value : -value, unit);
    }
    let format = unitFormats.get(unit);
    if (!format) {
        format = new Intl.NumberFormat(locale.value, { style: 'unit', unit, unitDisplay: 'long', useGrouping: false });
        unitFormats.set(unit, format);
    }
    return format.format(value);
}

export function fromNowByDay(date: number | Date, appendAgoLabel?: boolean, useFullTimeWords?: boolean): string {
    const timestamp = Number(date);
    const midnight = new Date();
    if (timestamp > midnight.setHours(0, 0, 0, 0)) {
        return localize('today', 'Today');
    }
    if (timestamp > midnight.setDate(midnight.getDate() - 1)) {
        return localize('yesterday', 'Yesterday');
    }
    return fromNow(date, appendAgoLabel, useFullTimeWords);
}

export function getDurationString(ms: number, useFullTimeWords?: boolean) {
    const seconds = Math.abs(ms / 1000);
    if (seconds < 1) {
        return useFullTimeWords
            ? localize('duration.ms.full', '{0} milliseconds', ms)
            : localize('duration.ms', '{0}ms', ms);
    }
    if (seconds < minute) {
        return useFullTimeWords
            ? localize('duration.s.full', '{0} seconds', Math.round(ms) / 1000)
            : localize('duration.s', '{0}s', Math.round(ms) / 1000);
    }
    if (seconds < hour) {
        return useFullTimeWords
            ? localize('duration.m.full', '{0} minutes', Math.round(ms / (1000 * minute)))
            : localize('duration.m', '{0} mins', Math.round(ms / (1000 * minute)));
    }
    if (seconds < day) {
        return useFullTimeWords
            ? localize('duration.h.full', '{0} hours', Math.round(ms / (1000 * hour)))
            : localize('duration.h', '{0} hrs', Math.round(ms / (1000 * hour)));
    }
    return localize('duration.d', '{0} days', Math.round(ms / (1000 * day)));
}

/** Log and sync filenames use local wall time with an ISO suffix. */
export function toLocalISOString(date: Date): string {
    const local = new Date(0);
    local.setUTCFullYear(date.getFullYear(), date.getMonth(), date.getDate());
    local.setUTCHours(date.getHours(), date.getMinutes(), date.getSeconds(), date.getMilliseconds());
    return local.toISOString();
}
