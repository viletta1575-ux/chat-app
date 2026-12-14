const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');
const bcrypt = require('bcryptjs');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: "*", methods: ["GET", "POST"] },
  maxHttpBufferSize: 5e6 // 5 MB для картинок
});

app.use(express.json({ limit: '10mb' }));

// ===== Хранилище в памяти =====
const users = new Map();       // username -> { passwordHash, avatarColor }
const onlineUsers = new Map(); // username -> socketId
const messages = [];           // { id, from, to, text, image, time, read }

// ===== Раздача клиента =====
app.get('/', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

// ===== API регистрации/входа =====
app.post('/api/register', async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password) return res.status(400).json({ error: 'Заполните все поля' });
  if (username.length < 2 || username.length > 20) return res.status(400).json({ error: 'Логин от 2 до 20 символов' });
  if (password.length < 4) return res.status(400).json({ error: 'Пароль минимум 4 символа' });
  if (users.has(username)) return res.status(400).json({ error: 'Логин уже занят' });

  const passwordHash = await bcrypt.hash(password, 10);
  const colors = ['#e17076','#7bc862','#65aadd','#a695e7','#ee7aae','#faa774','#6ec9cb'];
  const avatarColor = colors[Math.floor(Math.random() * colors.length)];
  users.set(username, { passwordHash, avatarColor });
  res.json({ ok: true });
});

app.post('/api/login', async (req, res) => {
  const { username, password } = req.body;
  const user = users.get(username);
  if (!user) return res.status(400).json({ error: 'Пользователь не найден' });
  const ok = await bcrypt.compare(password, user.passwordHash);
  if (!ok) return res.status(400).json({ error: 'Неверный пароль' });
  res.json({ ok: true, avatarColor: user.avatarColor });
});

app.get('/api/users', (req, res) => {
  const list = [];
  for (const [name, data] of users.entries()) {
    list.push({
      username: name,
      avatarColor: data.avatarColor,
      online: onlineUsers.has(name)
    });
  }
  res.json(list);
});

app.get('/api/messages', (req, res) => {
  const { user, with: withUser } = req.query;
  const filtered = messages.filter(m =>
    (m.from === user && m.to === withUser) ||
    (m.from === withUser && m.to === user)
  );
  res.json(filtered);
});

// ===== Socket.io =====
io.on('connection', (socket) => {
  let currentUser = null;

  socket.on('login', (username) => {
    if (!users.has(username)) return;
    currentUser = username;
    onlineUsers.set(username, socket.id);
    io.emit('users_update', getUsersList());
  });

  socket.on('send_message', (data) => {
    const { to, text, image } = data;
    if (!currentUser || !to) return;
    const msg = {
      id: Date.now() + Math.random(),
      from: currentUser,
      to,
      text: text || '',
      image: image || null,
      time: Date.now()
    };
    messages.push(msg);
    io.emit('new_message', msg);
  });

  socket.on('disconnect', () => {
    if (currentUser && onlineUsers.get(currentUser) === socket.id) {
      onlineUsers.delete(currentUser);
      io.emit('users_update', getUsersList());
    }
  });
});

function getUsersList() {
  const list = [];
  for (const [name, data] of users.entries()) {
    list.push({
      username: name,
      avatarColor: data.avatarColor,
      online: onlineUsers.has(name)
    });
  }
  return list;
}

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`Сервер запущен на порту ${PORT}`);
});
