// Summary arithmetic and the JSON shape for the frame rows.
import Foundation

func pct(_ values: [Double], _ q: Double) -> Double {
	guard !values.isEmpty else { return -1 }
	let i = min(values.count - 1, Int((q * Double(values.count)).rounded(.up)) - 1)
	return values[max(0, i)]
}

func r3(_ value: Double) -> Double { (value * 1000).rounded() / 1000 }

func frameSummary(
	row: String, submitted: Int, presented: Int, wallMs: Double,
	cpu: [Double], gpu: [Double], acquire: [Double], intervals: [Double],
	displaySync: Bool, drawables: Int, quads: Int, execToStartMs: Double
) -> [String: Any] {
	let totalCpu = cpu.reduce(0, +)
	let totalGpu = gpu.reduce(0, +)
	let totalAcquire = acquire.reduce(0, +)
	let sorted = intervals.sorted()
	let median = pct(sorted, 0.5)
	let dropped = median > 0 ? intervals.filter { $0 > 1.5 * median }.count : 0
	return [
		"row": row,
		"frames": submitted,
		"presented": presented,
		"wallMs": r3(wallMs),
		"fps": submitted > 0 ? (Double(submitted) / wallMs * 1000 * 100).rounded() / 100 : -1,
		"cpuPerFrameMs": cpu.isEmpty ? -1 : r3(totalCpu / Double(cpu.count)),
		"cpuP95Ms": cpu.isEmpty ? -1 : r3(pct(cpu.sorted(), 0.95)),
		"acquirePerFrameMs": acquire.isEmpty ? -1 : r3(totalAcquire / Double(acquire.count)),
		"acquireP95Ms": acquire.isEmpty ? -1 : r3(pct(acquire.sorted(), 0.95)),
		"gpuPerFrameMs": gpu.isEmpty ? -1 : r3(totalGpu / Double(gpu.count)),
		"gpuP95Ms": gpu.isEmpty ? -1 : r3(pct(gpu.sorted(), 0.95)),
		"cpuTotalMs": r3(totalCpu),
		"gpuTotalMs": r3(totalGpu),
		"intervalP50Ms": median < 0 ? -1 : r3(median),
		"intervalP95Ms": sorted.isEmpty ? -1 : r3(pct(sorted, 0.95)),
		"droppedFrames": dropped,
		"displaySync": displaySync,
		"drawables": drawables,
		"quads": quads,
		"execToStartMs": r3(execToStartMs),
	]
}
