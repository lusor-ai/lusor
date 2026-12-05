import * as core from "../../core/index.js";
import * as errors from "../../errors/index.js";
import type * as Lusor from "../index.js";

/**
 * @deprecated The API answers these errors as 503: catch {@link Lusor.ServiceUnavailableError}.
 * `instanceof BadGatewayError` still holds for any `LusorError` with status 502.
 */
export class BadGatewayError extends errors.LusorError {
    declare public readonly body: Lusor.ErrorResponse;

    constructor(body: Lusor.ErrorResponse, rawResponse?: core.RawResponse) {
        super({ message: "BadGatewayError", statusCode: 502, body, rawResponse });
        Object.setPrototypeOf(this, new.target.prototype);
        this.name = "BadGatewayError";
    }

    static [Symbol.hasInstance](value: unknown): value is BadGatewayError {
        return value instanceof errors.LusorError && value.statusCode === 502;
    }
}

/**
 * @deprecated The API answers these errors as 503: catch {@link Lusor.ServiceUnavailableError}.
 * `instanceof GatewayTimeoutError` still holds for any `LusorError` with status 504.
 */
export class GatewayTimeoutError extends errors.LusorError {
    declare public readonly body: Lusor.ErrorResponse;

    constructor(body: Lusor.ErrorResponse, rawResponse?: core.RawResponse) {
        super({ message: "GatewayTimeoutError", statusCode: 504, body, rawResponse });
        Object.setPrototypeOf(this, new.target.prototype);
        this.name = "GatewayTimeoutError";
    }

    static [Symbol.hasInstance](value: unknown): value is GatewayTimeoutError {
        return value instanceof errors.LusorError && value.statusCode === 504;
    }
}
