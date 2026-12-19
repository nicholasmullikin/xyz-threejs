/*
 * Copyright (C) 2023-     XYZ maps contributors
 * Copyright (C) 2019-2021 HERE Europe B.V.
 * Licensed under Apache 2.0, see full license in LICENSE
 * SPDX-License-Identifier: Apache-2.0
 */

import { IChannel } from "./IChannel";

/**
 * Class allowing mixing several channels.
 */
export class MultiChannel implements IChannel {
    private readonly channels: IChannel[] = [];
    constructor(...channels: IChannel[]) {
        this.channels = channels;
    }

    error(message?: unknown, ...optionalParams: unknown[]) {
        for (const channel of this.channels) {
            channel.error(message, ...optionalParams);
        }
    }

    debug(message?: unknown, ...optionalParams: unknown[]) {
        for (const channel of this.channels) {
            channel.debug(message, ...optionalParams);
        }
    }

    info(message?: unknown, ...optionalParams: unknown[]) {
        for (const channel of this.channels) {
            channel.info(message, ...optionalParams);
        }
    }

    log(message?: unknown, ...optionalParams: unknown[]) {
        for (const channel of this.channels) {
            channel.log(message, ...optionalParams);
        }
    }

    trace(message?: unknown, ...optionalParams: unknown[]) {
        for (const channel of this.channels) {
            channel.trace(message, ...optionalParams);
        }
    }

    warn(message?: unknown, ...optionalParams: unknown[]) {
        for (const channel of this.channels) {
            channel.warn(message, ...optionalParams);
        }
    }
}
