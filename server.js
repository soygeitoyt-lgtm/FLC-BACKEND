const express = require("express");
const { Pool } = require("pg");
const cors = require("cors");
const bcrypt = require("bcrypt");
require("dotenv").config();

const app = express();

// Middleware
app.use(cors());
app.use(express.json());

// =============== BASE DE DATOS (POSTGRESQL) ===============
const pool = new Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: {
        rejectUnauthorized: false
    }
});

pool.on("error", (err) => {
    console.error("Error en pool de BD:", err);
});

// Inicializar tablas
async function initializeDatabase() {
    try {
        // Tabla de wallets
        await pool.query(`
            CREATE TABLE IF NOT EXISTS wallets (
                id SERIAL PRIMARY KEY,
                username TEXT UNIQUE NOT NULL,
                password TEXT NOT NULL,
                balance INTEGER DEFAULT 100,
                suspended INTEGER DEFAULT 0,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);

        // Tabla de transacciones
        await pool.query(`
            CREATE TABLE IF NOT EXISTS transactions (
                id SERIAL PRIMARY KEY,
                sender INTEGER NOT NULL,
                receiver INTEGER NOT NULL,
                amount INTEGER NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
                FOREIGN KEY(sender) REFERENCES wallets(id),
                FOREIGN KEY(receiver) REFERENCES wallets(id)
            )
        `);

        // Tabla de avisos globales
        await pool.query(`
            CREATE TABLE IF NOT EXISTS notices (
                id SERIAL PRIMARY KEY,
                message TEXT NOT NULL,
                created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
            )
        `);

        console.log("✅ Tablas inicializadas en PostgreSQL");
    } catch (err) {
        console.error("Error al inicializar tablas:", err);
    }
}

// =============== HELPERS ===============
async function runAsync(sql, params = []) {
    try {
        const result = await pool.query(sql, params);
        return { lastID: result.rows[0]?.id, changes: result.rowCount };
    } catch (err) {
        throw err;
    }
}

async function getAsync(sql, params = []) {
    try {
        const result = await pool.query(sql, params);
        return result.rows[0];
    } catch (err) {
        throw err;
    }
}

async function allAsync(sql, params = []) {
    try {
        const result = await pool.query(sql, params);
        return result.rows;
    } catch (err) {
        throw err;
    }
}

// =============== RUTAS ===============

// --- CREATE WALLET ---
app.post("/createWallet", async (req, res) => {
    try {
        const { username, password } = req.body;

        if (!username || !password) {
            return res.json({ error: "Faltan usuario o contraseña" });
        }

        if (username.length < 3 || password.length < 4) {
            return res.json({ error: "Usuario y contraseña muy cortos" });
        }

        // Hashear contraseña
        const hashedPassword = await bcrypt.hash(password, 10);

        // Crear wallet
        const result = await pool.query(
            "INSERT INTO wallets (username, password) VALUES ($1, $2) RETURNING id",
            [username, hashedPassword]
        );

        const walletId = result.rows[0].id;

        res.json({ 
            walletId, 
            username,
            message: "Wallet creada exitosamente"
        });

    } catch (err) {
        console.error(err);
        if (err.code === "23505") { // Unique violation en PostgreSQL
            res.json({ error: "Ese usuario ya existe" });
        } else {
            res.json({ error: "Error al crear wallet" });
        }
    }
});

// --- LOGIN ---
app.post("/login", async (req, res) => {
    try {
        const { walletId, password } = req.body;

        if (!walletId || !password) {
            return res.json({ error: "Faltan ID o contraseña" });
        }

        const wallet = await getAsync(
            "SELECT id, username, password, suspended FROM wallets WHERE id = $1",
            [walletId]
        );

        if (!wallet) {
            return res.json({ error: "Wallet no encontrada" });
        }

        if (wallet.suspended) {
            return res.json({ error: "Wallet suspendida" });
        }

        const isValid = await bcrypt.compare(password, wallet.password);

        if (!isValid) {
            return res.json({ error: "Contraseña incorrecta" });
        }

        res.json({ 
            walletId: wallet.id, 
            username: wallet.username 
        });

    } catch (err) {
        console.error(err);
        res.json({ error: "Error al iniciar sesión" });
    }
});

// --- BALANCE ---
app.get("/balance/:walletId", async (req, res) => {
    try {
        const { walletId } = req.params;

        const wallet = await getAsync(
            "SELECT balance, suspended FROM wallets WHERE id = $1",
            [walletId]
        );

        if (!wallet) {
            return res.json({ error: "Wallet no encontrada" });
        }

        if (wallet.suspended) {
            return res.json({ error: "Wallet suspendida" });
        }

        res.json({ balance: wallet.balance });

    } catch (err) {
        console.error(err);
        res.json({ error: "Error al obtener balance" });
    }
});

// --- TRANSFER ---
app.post("/transfer", async (req, res) => {
    try {
        const { from, to, toUsername, amount } = req.body;

        if (!from || !amount) {
            return res.json({ error: "Faltan datos" });
        }

        // Permitir enviar por ID (to) o por username (toUsername)
        let toWalletId = to;
        if (!toWalletId && toUsername) {
            const target = await getAsync(
                "SELECT id FROM wallets WHERE username = $1 AND suspended = 0",
                [toUsername]
            );
            if (!target) {
                return res.json({ error: "Usuario no encontrado" });
            }
            toWalletId = target.id;
        }

        if (!toWalletId) {
            return res.json({ error: "Falta destino" });
        }


        if (toWalletId === from) {
            return res.json({ error: "No puedes enviar a ti mismo" });
        }


        if (amount <= 0) {
            return res.json({ error: "Monto debe ser positivo" });
        }

        // Verificar que ambas wallets existan
        const fromWallet = await getAsync("SELECT balance FROM wallets WHERE id = $1", [from]);
        const toWallet = await getAsync("SELECT balance FROM wallets WHERE id = $1", [toWalletId]);


        if (!fromWallet || !toWallet) {
            return res.json({ error: "Una de las wallets no existe" });
        }

        if (fromWallet.suspended) {
            return res.json({ error: "Wallet suspendida" });
        }

        if (fromWallet.balance < amount) {
            return res.json({ error: "Balance insuficiente" });
        }

        // Hacer la transferencia
        await pool.query("UPDATE wallets SET balance = balance - $1 WHERE id = $2", [amount, from]);
        await pool.query("UPDATE wallets SET balance = balance + $1 WHERE id = $2", [amount, toWalletId]);
        await pool.query(
            "INSERT INTO transactions (sender, receiver, amount) VALUES ($1, $2, $3)",
            [from, toWalletId, amount]
        );


        const newBalance = await getAsync("SELECT balance FROM wallets WHERE id = $1", [from]);


        res.json({ 
            success: true, 
            newBalance: newBalance.balance,
            message: "Transferencia completada" 
        });

    } catch (err) {
        console.error(err);
        res.json({ error: "Error en transferencia" });
    }
});

// --- TRANSACTIONS ---
app.get("/transactions/:walletId", async (req, res) => {
    try {
        const { walletId } = req.params;

        const wallet = await getAsync("SELECT suspended FROM wallets WHERE id = $1", [walletId]);
        if (!wallet) {
            return res.json({ error: "Wallet no encontrada" });
        }
        if (wallet.suspended) {
            return res.json({ error: "Wallet suspendida" });
        }

        const transactions = await allAsync(
            `SELECT id, sender, receiver, amount, created_at 
             FROM transactions 
             WHERE sender = $1 OR receiver = $2 
             ORDER BY created_at DESC LIMIT 50`,
            [walletId, walletId]
        );

        res.json({ 
            history: transactions.map(tx => ({
                id: tx.id,
                sender: tx.sender,
                receiver: tx.receiver,
                amount: tx.amount,
                created_at: tx.created_at
            }))
        });

    } catch (err) {
        console.error(err);
        res.json({ error: "Error al obtener transacciones" });
    }
});

// =============== ADMIN ===============

const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || "dani2050";

// --- GRANT (cambiar balance) ---
app.post("/admin/grant", async (req, res) => {
    try {
        const { adminPassword, walletId, amount } = req.body;

        if (adminPassword !== ADMIN_PASSWORD) {
            return res.json({ error: "Contraseña admin incorrecta" });
        }

        if (!walletId || amount === undefined) {
            return res.json({ error: "Faltan datos" });
        }

        const wallet = await getAsync("SELECT balance FROM wallets WHERE id = $1", [walletId]);

        if (!wallet) {
            return res.json({ error: "Wallet no encontrada" });
        }

        const newBalance = wallet.balance + amount;

        if (newBalance < 0) {
            return res.json({ error: "El balance no puede ser negativo" });
        }

        await pool.query("UPDATE wallets SET balance = $1 WHERE id = $2", [newBalance, walletId]);

        res.json({ 
            success: true, 
            newBalance,
            message: "Balance actualizado" 
        });

    } catch (err) {
        console.error(err);
        res.json({ error: "Error en admin grant" });
    }
});

// --- SUSPEND ---
app.post("/admin/suspend", async (req, res) => {
    try {
        const { adminPassword, walletId, reason } = req.body;

        if (adminPassword !== ADMIN_PASSWORD) {
            return res.json({ error: "Contraseña admin incorrecta" });
        }

        if (!walletId) {
            return res.json({ error: "Falta ID de wallet" });
        }

        const wallet = await getAsync("SELECT id FROM wallets WHERE id = $1", [walletId]);

        if (!wallet) {
            return res.json({ error: "Wallet no encontrada" });
        }

        await pool.query("UPDATE wallets SET suspended = 1 WHERE id = $1", [walletId]);

        res.json({ 
            success: true, 
            message: `Wallet ${walletId} suspendida. Razón: ${reason || "N/A"}` 
        });

    } catch (err) {
        console.error(err);
        res.json({ error: "Error al suspender wallet" });
    }
});

// --- DELETE WALLET ---
app.post("/admin/deleteWallet", async (req, res) => {
    try {
        const { adminPassword, walletId, reason } = req.body;

        if (adminPassword !== ADMIN_PASSWORD) {
            return res.json({ error: "Contraseña admin incorrecta" });
        }

        if (!walletId) {
            return res.json({ error: "Falta ID de wallet" });
        }

        // Primero borrar transacciones asociadas
        await pool.query("DELETE FROM transactions WHERE sender = $1 OR receiver = $2", [walletId, walletId]);

        // Luego borrar la wallet
        const result = await pool.query("DELETE FROM wallets WHERE id = $1", [walletId]);

        if (result.rowCount === 0) {
            return res.json({ error: "Wallet no encontrada" });
        }

        res.json({ 
            success: true, 
            message: `Wallet ${walletId} eliminada. Razón: ${reason || "N/A"}` 
        });

    } catch (err) {
        console.error(err);
        res.json({ error: "Error al borrar wallet" });
    }
});

// --- NOTICE (avisos globales) ---
app.post("/admin/notice", async (req, res) => {
    try {
        const { adminPassword, message } = req.body;

        if (adminPassword !== ADMIN_PASSWORD) {
            return res.json({ error: "Contraseña admin incorrecta" });
        }

        if (!message) {
            return res.json({ error: "Falta mensaje" });
        }

        // Borrar avisos anteriores y crear uno nuevo
        await pool.query("DELETE FROM notices");
        await pool.query("INSERT INTO notices (message) VALUES ($1)", [message]);

        res.json({ 
            success: true, 
            message: "Aviso publicado" 
        });

    } catch (err) {
        console.error(err);
        res.json({ error: "Error al publicar aviso" });
    }
});

// --- CLEAR NOTICE ---
app.post("/admin/notice/clear", async (req, res) => {
    try {
        const { adminPassword } = req.body;

        if (adminPassword !== ADMIN_PASSWORD) {
            return res.json({ error: "Contraseña admin incorrecta" });
        }

        await pool.query("DELETE FROM notices");

        res.json({ 
            success: true, 
            message: "Avisos borrados" 
        });

    } catch (err) {
        console.error(err);
        res.json({ error: "Error al borrar avisos" });
    }
});

// --- GET NOTICE (para que la consola lo lea) ---
app.get("/admin/notice", async (req, res) => {
    try {
        const notice = await getAsync("SELECT message FROM notices LIMIT 1");

        res.json({ 
            message: notice ? notice.message : null 
        });

    } catch (err) {
        console.error(err);
        res.json({ error: "Error al obtener aviso" });
    }
});

// --- WALLET SEARCH (autocomplete destino) ---
app.get("/wallets/search", async (req, res) => {
    try {
        const prefix = (req.query.prefix || "").toString().trim();
        if (!prefix) return res.json({ wallets: [] });

        // Busca por username que empiece con prefix (case-insensitive)
        const wallets = await allAsync(
            "SELECT id, username FROM wallets WHERE suspended = 0 AND username ILIKE $1 ORDER BY id ASC LIMIT 10",
            [prefix + "%"]
        );

        res.json({ wallets });
    } catch (err) {
        console.error(err);
        res.json({ wallets: [] });
    }
});

// =============== INICIAR SERVIDOR ===============
const PORT = process.env.PORT || 5000;


async function startServer() {
    try {
        await initializeDatabase();

        app.listen(PORT, () => {
            console.log(`\n🚀 FLC Backend corriendo en puerto ${PORT}\n`);
            console.log("Endpoints disponibles:");
            console.log("  POST   /createWallet");
            console.log("  POST   /login");
            console.log("  GET    /balance/:walletId");
            console.log("  POST   /transfer");
            console.log("  GET    /transactions/:walletId");
            console.log("  POST   /admin/grant");
            console.log("  POST   /admin/suspend");
            console.log("  POST   /admin/deleteWallet");
            console.log("  POST   /admin/notice");
            console.log("  POST   /admin/notice/clear");
            console.log("  GET    /admin/notice\n");
        });
    } catch (err) {
        console.error("Error al iniciar servidor:", err);
        process.exit(1);
    }
}

startServer();

// Cerrar pool al terminar
process.on("SIGINT", async () => {
    console.log("\n✋ Cerrando conexión a BD...");
    await pool.end();
    console.log("✅ BD desconectada");
    process.exit();
});
