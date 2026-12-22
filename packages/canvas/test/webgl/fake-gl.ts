/**
 * @copyright Copyright (C) 2019 NoxFly
 * @license AGPL-3.0-or-later, see LICENSE.txt
 * @author NoxFly
 * @package NoxFly/canvas
 * @see https://github.com/NoxFly/canvas
 */

/** A WebGL2 context that records what it is asked: enough to test what the renderer sends, without a GPU. */
export interface GlCall {
    name: string;
    args: unknown[];
}

export interface FakeGl {
    gl: WebGL2RenderingContext;
    calls: GlCall[];
    /** Copies of what was given to `bufferData`, in order. */
    uploads: Float32Array[];
    /** The calls with this name. */
    named(name: string): GlCall[];
}

export function createFakeGl(): FakeGl {
    const calls: GlCall[] = [];
    const uploads: Float32Array[] = [];
    const constants = new Map<string, number>();
    const objects = new Set([
        "createShader",
        "createProgram",
        "createBuffer",
        "createVertexArray",
        "createTexture",
        "createFramebuffer",
        "createRenderbuffer",
    ]);
    const truthy = new Set(["getShaderParameter", "getProgramParameter"]);

    const gl = new Proxy({} as Record<string, unknown>, {
        get(_target: object, key: string | symbol): unknown {
            if (typeof key === "symbol") {
                return undefined;
            }

            // GL constants are upper case: give each a distinct number
            if (/^[A-Z][A-Z0-9_]*$/.test(key)) {
                if (!constants.has(key)) {
                    constants.set(key, constants.size + 1);
                }

                return constants.get(key);
            }

            return (...args: unknown[]): unknown => {
                // a renderer reuses its arrays of uniforms: keep the values they had at the call
                const kept = key.startsWith("uniform")
                    ? args.map((arg: unknown): unknown => (arg instanceof Float32Array ? arg.slice() : arg))
                    : args;
                calls.push({ name: key, args: kept });

                if (key === "bufferData" && ArrayBuffer.isView(args[1])) {
                    const view = args[1] as Float32Array;
                    uploads.push(
                        new Float32Array(view.buffer.slice(view.byteOffset, view.byteOffset + view.byteLength)),
                    );
                }

                if (objects.has(key)) {
                    return { created: key };
                }

                if (truthy.has(key)) {
                    return true;
                }

                if (key === "checkFramebufferStatus") {
                    return (
                        constants.get("FRAMEBUFFER_COMPLETE") ?? (gl as Record<string, unknown>).FRAMEBUFFER_COMPLETE
                    );
                }

                if (key === "getUniformLocation") {
                    return { name: args[1] };
                }

                if (key === "getContextAttributes") {
                    return { stencil: true };
                }

                if (key === "getExtension") {
                    return { loseContext: (): void => {} };
                }

                return undefined;
            };
        },
    });

    return {
        gl: gl as unknown as WebGL2RenderingContext,
        calls,
        uploads,
        named: (name: string): GlCall[] => calls.filter(call => call.name === name),
    };
}

/**
 * `gl` whose shaders holding `word` do not compile, with `log` for message: the programs they are attached to do not
 * link either, as with a driver.
 */
export function withCompileFailure(gl: WebGL2RenderingContext, word: string, log: string): WebGL2RenderingContext {
    const sources = new WeakMap<object, string>();
    const broken = new WeakSet<object>();
    return new Proxy(gl, {
        get(target: WebGL2RenderingContext, key: string | symbol): unknown {
            const original = Reflect.get(target, key) as unknown;

            if (key === "shaderSource") {
                return (object: object, source: string): void => {
                    (original as (...args: unknown[]) => void)(object, source);
                    sources.set(object, source);
                };
            }

            if (key === "attachShader") {
                return (program: object, object: object): void => {
                    (original as (...args: unknown[]) => void)(program, object);

                    if (sources.get(object)?.includes(word)) {
                        broken.add(program);
                    }
                };
            }

            if (key === "getShaderParameter") {
                return (object: object): boolean => !sources.get(object)?.includes(word);
            }

            if (key === "getProgramParameter") {
                return (program: object): boolean => !broken.has(program);
            }

            if (key === "getShaderInfoLog") {
                return (): string => log;
            }

            return original;
        },
    });
}
