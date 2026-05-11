# HASH256 CLI Miner

CLI miner untuk HASH256 dari `https://hash256.org/mine`.

Script ini mengambil challenge dari smart contract, mencari nonce yang memenuhi difficulty, lalu submit transaksi `mine(nonce)` ke Ethereum mainnet.

Miner default sekarang memakai semua core CPU yang tersedia melalui Node.js `worker_threads`, jadi bisa dipakai di VPS atau instance CPU Vast.ai.

## Peringatan

- Mining ini memakai Ethereum mainnet.
- Wallet harus punya ETH untuk gas.
- Jangan pakai private key wallet utama. Lebih aman pakai wallet baru khusus mining.
- Jangan commit file `.env`.
- Jalankan hanya di server atau instance Vast.ai yang memang kamu sewa/izinkan.
- Verifikasi sendiri alamat kontrak sebelum mengirim transaksi: `https://etherscan.io/address/0xAC7b5d06fa1e77D08aea40d46cB7C5923A87A0cc`.

## Kebutuhan

- Ubuntu/VPS
- Node.js 18 atau lebih baru
- npm
- Wallet Ethereum
- Private key wallet
- ETH untuk gas
- RPC Ethereum mainnet

## Install Node.js dan npm

Kalau memakai user biasa Ubuntu:

```bash
cd ~

sudo apt update
sudo apt install -y curl ca-certificates gnupg

curl -fsSL https://deb.nodesource.com/setup_22.x | sudo bash -
sudo apt install -y nodejs

node -v
npm -v
```

Kalau login sebagai root:

```bash
cd ~

apt update
apt install -y curl ca-certificates gnupg

curl -fsSL https://deb.nodesource.com/setup_22.x | bash -
apt install -y nodejs

node -v
npm -v
```

## Setup Project

```bash
git clone https://github.com/mrfunntastiic/hash256-cli
cd hash256-cli

npm install
cp .env.example .env
nano .env
```

Isi `.env`:

```env
RPC_URL=https://ethereum-rpc.publicnode.com
PRIVATE_KEY=0xPRIVATE_KEY_WALLET_KAMU
CPU_THREADS=auto
BATCH_SIZE=50000
REPORT_INTERVAL_MS=5000
```

Simpan di nano:

```text
CTRL + X
Y
Enter
```

## Cek State Kontrak

```bash
npm run check
```

Output akan menampilkan `genesisState` dan `miningState`.

## Jalankan CPU Miner

```bash
npm start
```

Default `CPU_THREADS=auto` akan memakai jumlah CPU yang tersedia. Kalau mau mengatur manual:

```bash
CPU_THREADS=4 npm run mine:cpu
```

Opsi CLI juga tersedia:

```bash
node miner.js --threads=8 --batch-size=100000 --report-interval-ms=5000
```

Contoh output:

```text
Wallet: 0x....
Contract: 0xAC7b5d06fa1e77D08aea40d46cB7C5923A87A0cc

Era: ...
Reward: ... HASH
Difficulty: ...
Epoch: ...
Challenge: 0x...
CPU threads: 8 (available: 8)
Batch size: 50000
Start nonce: ...
Scanned 1.20M hashes (240.00K/s)
FOUND nonce: ...
Hash: 0x...
Worker: 3
TX sent: 0x...
Success block: ...
```

## Mining CPU di Vast.ai

Pilih instance Vast.ai dengan banyak vCPU, lalu gunakan image Ubuntu/Node.js. Kalau image belum punya Node.js, install seperti instruksi di atas.

Setelah masuk ke terminal instance:

```bash
git clone https://github.com/mrfunntastiic/hash256-cli
cd hash256-cli
npm install
cp .env.example .env
nano .env
```

Isi `RPC_URL`, `PRIVATE_KEY`, dan biarkan `CPU_THREADS=auto` agar miner memakai semua vCPU yang tersedia. Jalankan:

```bash
npm run mine:cpu
```

Untuk menjalankan di background:

```bash
nohup npm run mine:cpu > miner.log 2>&1 &
tail -f miner.log
```

Kalau ingin membatasi penggunaan CPU di Vast.ai:

```bash
CPU_THREADS=2 npm run mine:cpu
```

## Error Umum

### `npm: command not found`

Node.js/npm belum terinstall.

```bash
sudo apt update
sudo apt install -y nodejs npm
```

Atau pakai NodeSource seperti instruksi install di atas.

### Permission denied saat `apt update`

Kamu bukan root.

```bash
sudo apt update
sudo apt install -y nodejs npm
```

### `Isi RPC_URL dan PRIVATE_KEY di file .env dulu`

File `.env` belum dibuat atau isinya belum benar.

```bash
cat .env
```

Harus ada:

```env
RPC_URL=...
PRIVATE_KEY=...
```

### Miner terlalu berat di CPU

Turunkan jumlah worker:

```bash
CPU_THREADS=2 npm run mine:cpu
```

### `insufficient funds`

Wallet tidak punya ETH untuk gas. Isi ETH dulu ke wallet tersebut.

### `execution reverted`

Kemungkinan mining belum aktif, nonce tidak valid, atau state kontrak berubah. Jalankan ulang miner atau cek state kontrak.

### `InsufficientWork`

Nonce yang ditemukan tidak memenuhi difficulty saat transaksi diproses. Jalankan ulang miner.

### `GenesisNotComplete`

Mining belum dibuka oleh kontrak. Tunggu sampai genesis selesai.
