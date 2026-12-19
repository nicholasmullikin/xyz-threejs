/*
 * Copyright (C) 2023-     XYZ maps contributors
 * Copyright (C) 2019-2021 HERE Europe B.V.
 * Licensed under Apache 2.0, see full license in LICENSE
 * SPDX-License-Identifier: Apache-2.0
 */

//    Mocha discourages using arrow functions, see https://mochajs.org/#arrow-functions

import { assert } from "chai";

import { inBrowserContext, inNodeContext, inWebWorkerContext } from "../lib/TestUtils";

describe("@xyzmaps/harp-test-utils", function () {
    describe("#in(Node,Browser, WebWorker)Context", function () {
        const platformAnswers = {
            inBrowser: inBrowserContext(),
            inWebWorker: inWebWorkerContext(),
            inNode: inNodeContext()
        };
        let oldWindow: unknown;
        let noRestoreWindow = false;
        let oldProcess: unknown;

        before(function () {
            oldWindow = (global as unknown as { window?: unknown; process?: unknown }).window;
            oldProcess = (global as unknown as { window?: unknown; process?: unknown }).process;
        });

        function cleanup() {
            if (oldProcess === undefined) {
                delete (global as unknown as { window?: unknown; process?: unknown }).process;
            } else {
                (global as unknown as { window?: unknown; process?: unknown }).process = oldProcess;
            }

            if (!noRestoreWindow) {
                (global as unknown as { window?: unknown; process?: unknown }).window = oldWindow;
            }
        }
        after(function () {
            cleanup();
        });

        it(`are not faked by window & process stubs stub`, async function () {
            try {
                (global as unknown as { window?: unknown; process?: unknown }).window = {
                    foo: "bar"
                };
            } catch {
                noRestoreWindow = true;
            }
            (global as unknown as { window?: unknown; process?: unknown }).process = {
                env: { NODE_ENV: "foo" }
            };
            assert.equal(platformAnswers.inBrowser, inBrowserContext());
            assert.equal(platformAnswers.inNode, inNodeContext());
            assert.equal(platformAnswers.inWebWorker, inWebWorkerContext());

            cleanup();
        });
    });
});
