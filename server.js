// server.js
// 运行：node server.js
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');


const app = express();
const server = http.createServer(app);
const io = new Server(server, {
cors: { origin: '*' }
});


app.use(express.static(path.join(__dirname, 'public')));


// --- 游戏状态管理 ---
// rooms: {
// [roomCode]: {
// board: number[15][15] (0 empty, 1 black, 2 white),
// turn: 1|2,
// players: { [socketId]: {color:1|2,name:string} },
// history: [{x,y,color}],
// winner: 0|1|2,
// }
// }
const SIZE = 15;
const rooms = new Map();


function emptyBoard() {
return Array.from({ length: SIZE }, () => Array(SIZE).fill(0));
}


function newRoom() {
return {
board: emptyBoard(),
turn: 1,
players: {},
history: [],
winner: 0,
};
}


function checkWin(board, x, y) {
const color = board[y][x];
if (!color) return 0;
const dirs = [
[1, 0], // 横
[0, 1], // 竖
[1, 1], // 斜↘
[1, -1], // 斜↗
];
for (const [dx, dy] of dirs) {
let count = 1;
for (let s = 1; s < 5; s++) {
const nx = x + dx * s, ny = y + dy * s;
if (nx < 0 || nx >= SIZE || ny < 0 || ny >= SIZE) break;
if (board[ny][nx] === color) count++; else break;
}
for (let s = 1; s < 5; s++) {
const nx = x - dx * s, ny = y - dy * s;
if (nx < 0 || nx >= SIZE || ny < 0 || ny >= SIZE) break;
if (board[ny][nx] === color) count++; else break;
}
if (count >= 5) return color;
}
return 0;
}


function getSeat(room) {
const colors = Object.values(room.players).map(p => p.color);
if (!colors.includes(1)) return 1; // 黑
if (!colors.includes(2)) return 2; // 白
return 0; // 观战
}


io.on('connection', (socket) => {
let joinedRoom = null;


socket.on('join', ({ roomCode, name }) => {
if (!roomCode || roomCode.length > 12) return;
if (!rooms.has(roomCode)) rooms.set(roomCode, newRoom());
const room = rooms.get(roomCode);


const color = getSeat(room);
room.players[socket.id] = { color, name: name?.slice(0, 20) || 'Guest' };
joinedRoom = roomCode;
socket.join(roomCode);


io.to(roomCode).emit('state', sanitize(room));
});


socket.on('place', ({ x, y }) => {
  const room = rooms.get(joinedRoom);
  if (!room || room.winner) return;

  const me = room.players[socket.id];
  if (!me || me.color === 0) return;
  if (room.turn !== me.color) return;
  if (x < 0 || x >= SIZE || y < 0 || y >= SIZE) return;
  if (room.board[y][x] !== 0) return;

  room.board[y][x] = me.color;
  room.history.push({ x, y, color: me.color });

  const w = checkWin(room.board, x, y);
  if (w) room.winner = w;
  else room.turn = room.turn === 1 ? 2 : 1;

  io.to(joinedRoom).emit('state', sanitize(room));
});
  // --- 悔棋
  socket.on('undo', () => {
    const room = rooms.get(joinedRoom);
    if (!room || room.history.length === 0 || room.winner) return;
    const last = room.history.pop();
    room.board[last.y][last.x] = 0;
    room.turn = last.color; // 轮到悔棋方
    io.to(joinedRoom).emit('state', sanitize(room));
  });

  // --- 认输
  socket.on('resign', () => {
    const room = rooms.get(joinedRoom);
    if (!room || room.winner) return;
    const me = room.players[socket.id];
    if (!me || me.color === 0) return;
    room.winner = me.color === 1 ? 2 : 1;
    io.to(joinedRoom).emit('state', sanitize(room));
  });

  // --- 重开
  socket.on('reset', () => {
    const room = rooms.get(joinedRoom);
    if (!room) return;
    rooms.set(joinedRoom, newRoom());
    const nr = rooms.get(joinedRoom);
    // 保留玩家昵称并重新分配席位
    for (const [sid, p] of Object.entries(room.players)) {
      nr.players[sid] = { color: getSeat(nr), name: p.name };
    }
    io.to(joinedRoom).emit('state', sanitize(nr));
  });

  // --- 聊天
  socket.on('chat', (msg) => {
    const room = rooms.get(joinedRoom);
    if (!room) return;
    const me = room.players[socket.id];
    const text = String(msg || '').slice(0, 200);
    io.to(joinedRoom).emit('chat', { name: me?.name || 'Guest', text });
  });

  // --- 断开连接
  socket.on('disconnect', () => {
    if (!joinedRoom) return;
    const room = rooms.get(joinedRoom);
    if (!room) return;
    delete room.players[socket.id];
    if (Object.keys(room.players).length === 0) {
      rooms.delete(joinedRoom);
    } else {
      io.to(joinedRoom).emit('state', sanitize(room));
    }
  });
});

// --- 发给前端的状态简化函数
function sanitize(room) {
  return {
    board: room.board,
    turn: room.turn,
    historyLen: room.history.length,
    players: Object.values(room.players).map(p => ({ color: p.color, name: p.name })),
    winner: room.winner,
  };
}

// --- 启动服务器
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Gomoku server listening on :' + PORT));

