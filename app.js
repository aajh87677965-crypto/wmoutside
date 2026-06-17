const express = require("express");
const path = require("path");
const session = require("express-session");
const bcrypt = require("bcrypt");
const sqlite3 = require("sqlite3").verbose();

const app = express();

const ADMIN_CODE = "7965";
const ADMIN_ID = "En_CE10";

// ===== DB =====
const db = new sqlite3.Database("./wmoutside.db");

// ===== DB 테이블 =====
db.run(`
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    username TEXT UNIQUE,
    password TEXT,
    nickname TEXT
)
`);

db.run(`
CREATE TABLE IF NOT EXISTS posts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT,
    content TEXT,
    author TEXT,
    views INTEGER DEFAULT 0,
    likes INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
)
`);

db.run(`
CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    post_id INTEGER,
    writer TEXT,
    text TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
)
`);

db.run(`
CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    type TEXT,          -- post / comment
    target_id INTEGER,  -- 게시글 or 댓글 id
    reason TEXT,
    reporter TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
)
`);

db.run(`
CREATE TABLE IF NOT EXISTS notices (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT,
    content TEXT,
    is_pinned INTEGER DEFAULT 0,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
)
`);




// ===== 기본 설정 =====
app.set("view engine", "ejs");
app.set("views", path.join(__dirname, "views"));

app.use(express.urlencoded({ extended: true }));

app.use("/uploads", express.static("uploads"));

app.use(session({
    secret: "wmoutside-secret",
    resave: false,
    saveUninitialized: false,
    cookie: { maxAge: 1000 * 60 * 60 * 24 * 7 }
}));

app.use(express.urlencoded({ extended: true }));

// 전역 유저
app.use((req, res, next) => {

    res.locals.user = req.session.user;
    res.locals.isAdmin = req.session.isAdmin; // 추가

    next();
});

// ===== 관리자 체크 =====
function isAdmin(req, res, next) {
    if (req.session.isAdmin) return next();
    return res.redirect("/admin");
}

// 공지

app.get("/notice", (req, res) => {

    db.all(`
        SELECT * FROM notices
        ORDER BY is_pinned DESC, id DESC
    `, [], (err, rows) => {

        if (err) {
            console.log(err);
            return res.send("공지 불러오기 실패");
        }

        res.render("notice", {
            notices: rows || [],
            isAdmin: req.session.isAdmin || false
        });

    });

});

// 공지 상세보기
app.get("/notice/:id", (req, res) => {

    db.get(
        "SELECT * FROM notices WHERE id = ?",
        [req.params.id],
        (err, row) => {

            if (!row) return res.send("공지 없음");

            res.render("notice_detail", {
                notice: row
            });

        }
    );

});

app.get("/admin/notice/write", isAdmin, (req, res) => {
    res.render("admin_notice_write");
});

app.post("/admin/notice/write", isAdmin, (req, res) => {

    const { title, content, pinned } = req.body;

    db.run(
        "INSERT INTO notices (title, content, is_pinned) VALUES (?, ?, ?)",
        [title, content, pinned ? 1 : 0],
        () => res.redirect("/notice")
    );

});

app.post("/admin/notice/delete/:id", isAdmin, (req, res) => {

    db.run(
        "DELETE FROM notices WHERE id = ?",
        [req.params.id],
        () => res.redirect("/notice")
    );

});

app.post("/admin/notice/edit/:id", isAdmin, (req, res) => {

    const { title, content, pinned } = req.body;

    db.run(
        "UPDATE notices SET title = ?, content = ?, is_pinned = ? WHERE id = ?",
        [title, content, pinned ? 1 : 0, req.params.id],
        (err) => {
            if (err) {
                console.log(err);
                return res.send("공지 수정 실패");
            }

            res.redirect("/notice");
        }
    );

});

app.get("/admin/notice/edit/:id", isAdmin, (req, res) => {

    db.get("SELECT * FROM notices WHERE id = ?", [req.params.id], (err, row) => {

        if (!row) return res.send("공지 없음");

        res.render("notice_edit", {
            notice: row
        });

    });

});

// ===== 메인 =====
app.get("/", (req, res) => {

    db.all("SELECT * FROM notices ORDER BY is_pinned DESC, id DESC", [], (err, notices) => {

        db.all("SELECT * FROM posts ORDER BY views DESC LIMIT 5", [], (err2, posts) => {

            res.render("index", {
                notices,
                posts,
                user: req.session.user
            });

        });

    });

});

// ===== 자유게시판 =====
app.get("/free", (req, res) => {

    const page = parseInt(req.query.page) || 1;
    const limit = 10;
    const offset = (page - 1) * limit;

    db.get(
        "SELECT COUNT(*) as count FROM posts",
        (err, row) => {

            const totalPages = Math.ceil(row.count / limit);

            db.all(
                "SELECT * FROM posts ORDER BY id DESC LIMIT ? OFFSET ?",
                [limit, offset],
                (err, posts) => {

                    res.render("free", {
                        posts,
                        currentPage: page,
                        totalPages
                    });

                }
            );

        }
    );

});

// 신고
app.get("/report/:type/:id", (req, res) => {

    if (!req.session.user) {
        return res.redirect("/login");
    }

    res.render("report", {
        type: req.params.type,
        id: req.params.id
    });

});

app.post("/report", (req, res) => {

    if (!req.session.user) {
        return res.redirect("/login");
    }

    const { type, target_id, reason } = req.body;

    db.run(
        "INSERT INTO reports (type, target_id, reason, reporter) VALUES (?, ?, ?, ?)",
        [type, target_id, reason, req.session.user.nickname],
        (err) => {
            if (err) return res.send("신고 실패");

            res.send("신고 완료");
        }
    );

});

app.get("/admin/comment/:id", isAdmin, (req, res) => {

    const commentId = req.params.id;

    db.get("SELECT * FROM comments WHERE id = ?", [commentId], (err, comment) => {

        if (!comment) return res.send("댓글 없음");

        db.get(
            "SELECT * FROM posts WHERE id = ?",
            [comment.post_id],
            (err2, post) => {

                db.all(
                    "SELECT * FROM comments WHERE post_id = ? ORDER BY id DESC",
                    [comment.post_id],
                    (err3, comments) => {

                        res.render("admin_post", {
                            post,
                            comments,
                            highlight: commentId // 👈 신고된 댓글 강조
                        });

                    }
                );

            }
        );

    });

});

app.post("/admin/comment/delete/:id", isAdmin, (req, res) => {

    db.run(
        "DELETE FROM comments WHERE id = ?",
        [req.params.id],
        (err) => {

            if (err) {
                return res.send("삭제 실패");
            }

            res.redirect(req.headers.referer || "/admin");
        }
    );

});

app.get("/admin/reports", isAdmin, (req, res) => {

    db.all("SELECT * FROM reports ORDER BY id DESC", [], (err, reports) => {
        res.render("admin_reports", { reports });
    });

});

// ===== 글쓰기 =====
app.get("/write", (req, res) => {
    if (!req.session.user) return res.redirect("/login");
    res.render("write");
});

app.post("/write", (req, res) => {

    console.log("WRITE HIT");
    console.log(req.body);

    if (!req.session.user) return res.redirect("/login");

    db.run(
        "INSERT INTO posts (title, content, author) VALUES (?, ?, ?)",
        [req.body.title, req.body.content, req.session.user.nickname],
        function(err) {
            if (err) {
                console.log("DB ERROR:", err);
                return res.send("저장 실패");
            }

            console.log("INSERT OK ID:", this.lastID);
            res.redirect("/free");
        }
    );

});

// ===== 게시글 상세 =====
app.get("/post/:id", (req, res) => {

    const postId = req.params.id;

    db.run(
        "UPDATE posts SET views = views + 1 WHERE id = ?",
        [postId]
    );

    db.get("SELECT * FROM posts WHERE id = ?", [postId], (err, post) => {

        if (!post) return res.send("게시글 없음");

        db.all(
            "SELECT * FROM comments WHERE post_id = ? ORDER BY id DESC",
            [postId],
            (err, comments) => {

                res.render("post", {
    post,
    comments,
    user:req.session.user
});

            }
        );

    });

});

app.get("/post/:id/like", (req,res)=>{

    if(!req.session.user){
        return res.send("로그인 필요");
    }

    db.get(
        "SELECT * FROM post_votes WHERE post_id=? AND username=?",
        [req.params.id, req.session.user.username],
        (err,row)=>{

            if(row){
                return res.send("이미 추천 또는 비추천했습니다.");
            }

            db.run(
                "UPDATE posts SET likes = COALESCE(likes,0)+1 WHERE id=?",
                [req.params.id]
            );

            db.run(
                "INSERT INTO post_votes(post_id,username,vote_type) VALUES(?,?,?)",
                [req.params.id, req.session.user.username, "like"]
            );

            res.redirect("/post/"+req.params.id);
        }
    );
});

app.get("/post/:id/dislike", (req,res)=>{

    if(!req.session.user){
        return res.send("로그인 필요");
    }

    db.get(
        "SELECT * FROM post_votes WHERE post_id=? AND username=?",
        [req.params.id, req.session.user.username],
        (err,row)=>{

            if(row){
                return res.send("이미 추천 또는 비추천했습니다.");
            }

            db.run(
                "UPDATE posts SET dislikes = COALESCE(dislikes,0)+1 WHERE id=?",
                [req.params.id]
            );

            db.run(
                "INSERT INTO post_votes(post_id,username,vote_type) VALUES(?,?,?)",
                [req.params.id, req.session.user.username, "dislike"]
            );

            res.redirect("/post/"+req.params.id);
        }
    );
});

// ===== 댓글 =====
app.post("/post/:id/comment", (req, res) => {

    if (!req.session.user) {
        return res.redirect("/login");
    }

    const postId = req.params.id;
    const text = req.body.text;
    const writer = req.session.user.nickname;

    db.run(
        "INSERT INTO comments (post_id, writer, text) VALUES (?, ?, ?)",
        [postId, writer, text],
        (err) => {
            if (err) return res.send("댓글 실패");
            res.redirect("/post/" + postId);
        }
    );
});

// ===== 관리자 로그인 =====
app.get("/admin", (req, res) => {
    res.send(`
        <h2>관리자 코드 입력</h2>
        <form method="POST" action="/admin">
            <input type="password" name="code" placeholder="관리자 코드">
            <button>확인</button>
        </form>
    `);
});

app.post("/admin", (req, res) => {
    if (req.body.code === ADMIN_CODE) {
        req.session.isAdmin = true;
        return res.redirect("/admin/panel");
    }
    res.send("코드 틀림");
});

app.get("/admin/post/:id", isAdmin, (req, res) => {

    const postId = req.params.id;

    db.get("SELECT * FROM posts WHERE id = ?", [postId], (err, post) => {

        if (!post) return res.send("게시글 없음");

        db.all(
            "SELECT * FROM comments WHERE post_id = ? ORDER BY id DESC",
            [postId],
            (err, comments) => {

                res.render("post", {
    post,
    comments,
    user:req.session.user
});

            }
        );

    });

});

app.get("/admin/panel", isAdmin, (req, res) => {
    db.all("SELECT * FROM posts ORDER BY id DESC", [], (err, posts) => {
        res.render("admin", { posts });
    });
});

app.post("/admin/delete/:id", isAdmin, (req, res) => {
    db.run("DELETE FROM posts WHERE id = ?", [req.params.id], () => {
        res.redirect("/admin/panel");
    });
});

// ===== 로그인 =====
app.get("/login", (req, res) => {
    res.render("login");
});

app.get("/register", (req, res) => {
    res.render("register");
});

app.post("/register", async (req, res) => {

    const hash = await bcrypt.hash(req.body.password, 10);

    db.run(
        "INSERT INTO users (username, password, nickname) VALUES (?, ?, ?)",
        [req.body.username, hash, req.body.nickname],
        (err) => {
            if (err) return res.send("가입 실패");
            res.redirect("/login");
        }
    );

});

app.post("/login", (req, res) => {

    db.get(
        "SELECT * FROM users WHERE username = ?",
        [req.body.username],
        async (err, user) => {

            if (!user) return res.send("유저 없음");

            const ok = await bcrypt.compare(req.body.password, user.password);

            if (!ok) return res.send("비밀번호 틀림");

            req.session.user = {
                id: user.id,
                username: user.username,
                nickname: user.nickname
            };

            const remember = req.body.remember === "on";

            if (remember) {
                req.session.cookie.maxAge = 1000 * 60 * 60 * 24 * 7;
            } else {
                req.session.cookie.expires = false;
            }

            res.redirect("/");
        }
    );
});

// ===== 로그아웃 =====
app.get("/logout", (req, res) => {
    req.session.destroy(() => {
        res.redirect("/");
    });
});

// ===== 서버 =====
app.listen(process.env.PORT || 3000, () => {
    console.log("WMoutside 서버 실행");
});