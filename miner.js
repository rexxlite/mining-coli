const { ethers } = require("ethers");
const os = require("os");
const { Worker, isMainThread, parentPort, workerData } = require("worker_threads");

require("dotenv").config();

const RPC_URL = process.env.RPC_URL;
const PRIVATE_KEY = process.env.PRIVATE_KEY;
const CONTRACT_ADDRESS = "0xAC7b5d06fa1e77D08aea40d46cB7C5923A87A0cc";
const DEFAULT_BATCH_SIZE = 50000;
const DEFAULT_REPORT_INTERVAL_MS = 5000;

const ABI = [
  "function getChallenge(address miner) view returns (bytes32)",
  "function miningState() view returns (uint256 era,uint256 reward,uint256 difficulty,uint256 minted,uint256 remaining,uint256 epoch,uint256 epochBlocksLeft_)",
  "function mine(uint256 nonce)"
];

function getArgValue(name) {
  const prefix = `${name}=`;
  const arg = process.argv.slice(2).find((item) => item === name || item.startsWith(prefix));

  if (!arg) {
    return undefined;
  }

  if (arg === name) {
    return "true";
  }

  return arg.slice(prefix.length);
}

function positiveInteger(value, fallback, name) {
  if (!value || value === "auto") {
    return fallback;
  }

  const parsed = Number.parseInt(value, 10);

  if (!Number.isSafeInteger(parsed) || parsed < 1) {
    throw new Error(`${name} harus angka positif.`);
  }

  return parsed;
}

function availableCpuCount() {
  if (typeof os.availableParallelism === "function") {
    return os.availableParallelism();
  }

  return os.cpus().length || 1;
}

function getConfig() {
  const availableCpus = availableCpuCount();
  const threadValue = getArgValue("--threads") || process.env.CPU_THREADS || process.env.THREADS || "auto";
  const batchValue = getArgValue("--batch-size") || process.env.BATCH_SIZE;
  const reportValue = getArgValue("--report-interval-ms") || process.env.REPORT_INTERVAL_MS;

  return {
    availableCpus,
    threads: positiveInteger(threadValue, availableCpus, "CPU_THREADS"),
    batchSize: positiveInteger(batchValue, DEFAULT_BATCH_SIZE, "BATCH_SIZE"),
    reportIntervalMs: positiveInteger(
      reportValue,
      DEFAULT_REPORT_INTERVAL_MS,
      "REPORT_INTERVAL_MS"
    )
  };
}

function requireEnv() {
  if (!RPC_URL || !PRIVATE_KEY) {
    console.error("Isi RPC_URL dan PRIVATE_KEY di file .env dulu.");
    console.error("Contoh: cp .env.example .env lalu edit PRIVATE_KEY.");
    process.exit(1);
  }

  if (!PRIVATE_KEY.startsWith("0x")) {
    console.error("PRIVATE_KEY harus diawali 0x.");
    process.exit(1);
  }
}

function randomNonce() {
  return BigInt(ethers.hexlify(ethers.randomBytes(8)));
}

function formatHashCount(value) {
  const numberValue = Number(value);

  if (numberValue >= 1_000_000_000) {
    return `${(numberValue / 1_000_000_000).toFixed(2)}B`;
  }

  if (numberValue >= 1_000_000) {
    return `${(numberValue / 1_000_000).toFixed(2)}M`;
  }

  if (numberValue >= 1_000) {
    return `${(numberValue / 1_000).toFixed(2)}K`;
  }

  return numberValue.toString();
}

function formatHashRate(totalHashes, startedAt) {
  const elapsedSeconds = Math.max((Date.now() - startedAt) / 1000, 1);
  return `${formatHashCount(totalHashes / BigInt(Math.floor(elapsedSeconds)))}/s`;
}

function runWorker() {
  const {
    workerId,
    challenge,
    difficulty,
    startNonce,
    step,
    batchSize,
    reportIntervalMs,
    stopBuffer
  } = workerData;
  const stopFlag = new Int32Array(stopBuffer);
  const difficultyNum = BigInt(difficulty);
  const stepSize = BigInt(step);
  const batch = BigInt(batchSize);
  let nonce = BigInt(startNonce);
  let pendingHashes = 0n;
  let lastReportAt = Date.now();

  function report(force = false) {
    const now = Date.now();

    if (!force && now - lastReportAt < reportIntervalMs) {
      return;
    }

    if (pendingHashes > 0n) {
      parentPort.postMessage({
        type: "progress",
        workerId,
        hashes: pendingHashes.toString(),
        nextNonce: nonce.toString()
      });
      pendingHashes = 0n;
    }

    lastReportAt = now;
  }

  function mineBatch() {
    try {
      for (let i = 0n; i < batch; i++) {
        if (Atomics.load(stopFlag, 0) !== 0) {
          report(true);
          return;
        }

        const hash = ethers.solidityPackedKeccak256(
          ["bytes32", "uint256"],
          [challenge, nonce]
        );

        pendingHashes++;

        if (BigInt(hash) < difficultyNum) {
          Atomics.store(stopFlag, 0, 1);
          parentPort.postMessage({
            type: "found",
            workerId,
            nonce: nonce.toString(),
            hash
          });
          return;
        }

        nonce += stepSize;
      }

      report();
      setImmediate(mineBatch);
    } catch (err) {
      parentPort.postMessage({
        type: "error",
        workerId,
        message: err.message || String(err)
      });
    }
  }

  mineBatch();
}

function searchNonce(challenge, difficulty, config) {
  const difficultyNum = BigInt(difficulty.toString());

  if (difficultyNum <= 0n) {
    throw new Error("Difficulty dari kontrak bernilai 0. Mining kemungkinan belum aktif.");
  }

  const stopBuffer = new SharedArrayBuffer(4);
  const stopFlag = new Int32Array(stopBuffer);
  const startNonce = randomNonce();
  const workers = [];
  const startedAt = Date.now();
  let totalHashes = 0n;
  let progressPrinted = false;
  let settled = false;

  console.log("CPU threads:", config.threads, `(available: ${config.availableCpus})`);
  console.log("Batch size:", config.batchSize);
  console.log("Start nonce:", startNonce.toString());

  return new Promise((resolve, reject) => {
    function cleanup() {
      Atomics.store(stopFlag, 0, 1);
      return Promise.allSettled(workers.map((worker) => worker.terminate()));
    }

    function finish(err, result) {
      if (settled) {
        return;
      }

      settled = true;
      cleanup().then(() => {
        if (progressPrinted) {
          process.stdout.write("\n");
        }

        if (err) {
          reject(err);
          return;
        }

        resolve(result);
      });
    }

    for (let workerId = 0; workerId < config.threads; workerId++) {
      const worker = new Worker(__filename, {
        workerData: {
          workerId,
          challenge,
          difficulty: difficultyNum.toString(),
          startNonce: (startNonce + BigInt(workerId)).toString(),
          step: config.threads,
          batchSize: config.batchSize,
          reportIntervalMs: config.reportIntervalMs,
          stopBuffer
        }
      });

      worker.on("message", (message) => {
        if (message.type === "progress") {
          totalHashes += BigInt(message.hashes);
          progressPrinted = true;
          process.stdout.write(
            `\rScanned ${formatHashCount(totalHashes)} hashes (${formatHashRate(
              totalHashes,
              startedAt
            )})`
          );
          return;
        }

        if (message.type === "found") {
          finish(null, message);
          return;
        }

        if (message.type === "error") {
          finish(new Error(`Worker ${message.workerId} gagal: ${message.message}`));
        }
      });

      worker.on("error", (err) => finish(err));
      worker.on("exit", (code) => {
        if (!settled && code !== 0) {
          finish(new Error(`Worker ${workerId} berhenti dengan exit code ${code}.`));
        }
      });

      workers.push(worker);
    }
  });
}

async function main() {
  if (!isMainThread) {
    runWorker();
    return;
  }

  requireEnv();

  const config = getConfig();
  const provider = new ethers.JsonRpcProvider(RPC_URL);
  const wallet = new ethers.Wallet(PRIVATE_KEY, provider);
  const contract = new ethers.Contract(CONTRACT_ADDRESS, ABI, wallet);

  console.log("Wallet:", wallet.address);
  console.log("Contract:", CONTRACT_ADDRESS);

  while (true) {
    const state = await contract.miningState();
    const difficulty = BigInt(state.difficulty.toString());
    const challenge = await contract.getChallenge(wallet.address);

    console.log("");
    console.log("Era:", state.era.toString());
    console.log("Reward:", ethers.formatUnits(state.reward, 18), "HASH");
    console.log("Difficulty:", difficulty.toString());
    console.log("Epoch:", state.epoch.toString());
    console.log("Challenge:", challenge);

    const result = await searchNonce(challenge, difficulty, config);

    console.log("");
    console.log("FOUND nonce:", result.nonce);
    console.log("Hash:", result.hash);
    console.log("Worker:", result.workerId);

    try {
      const tx = await contract.mine(BigInt(result.nonce));
      console.log("TX sent:", tx.hash);

      const receipt = await tx.wait();
      console.log("Success block:", receipt.blockNumber);
    } catch (err) {
      console.error("TX failed:", err.shortMessage || err.message);
    }
  }
}

main()
  .catch((err) => {
    console.error(err.shortMessage || err.message || err);
    process.exit(1);
  });
