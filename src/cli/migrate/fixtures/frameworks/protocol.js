const { Rpc } = require("@effect/rpc");
const { initTRPC } = require("@trpc/server");

const t = initTRPC.create();

module.exports.ping = Rpc.make("ping", {});
module.exports.pong = Rpc.make("pong", {});
module.exports.tick = Rpc.make("tick", {});
module.exports.router = t.router({
	ping: t.procedure.query(() => "pong"),
	tick: t.procedure.mutation(() => {}),
});
