/*
 * Copyright (C) 2023-     XYZ maps contributors
 * Copyright (C) 2019-2021 HERE Europe B.V.
 * Licensed under Apache 2.0, see full license in LICENSE
 * SPDX-License-Identifier: Apache-2.0
 */

/* eslint-disable no-console */

import { IChannel } from "./IChannel";

/**
 * Class for the default console channel.
 */

export class ConsoleChannel implements IChannel {
    error(message?: unknown, ...optionalParams: unknown[]) {
        console.error(message, ...optionalParams);
    }

    debug(message?: unknown, ...optionalParams: unknown[]) {
        console.debug(message, ...optionalParams);
    }

    info(message?: unknown, ...optionalParams: unknown[]) {
        console.info(message, ...optionalParams);
    }

    log(message?: unknown, ...optionalParams: unknown[]) {
        console.log(message, ...optionalParams);
    }

    trace(message?: unknown, ...optionalParams: unknown[]) {
        console.trace(message, ...optionalParams);
    }

    warn(message?: unknown, ...optionalParams: unknown[]) {
        console.warn(message, ...optionalParams);
    }
}
