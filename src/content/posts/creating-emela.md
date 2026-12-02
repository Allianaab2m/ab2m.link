---
title: Emela という自作言語を作っている
published: 2026-12-01
description: "エフェクト指向言語 Emela を作っている理由と，目指すところ・目指さないところ"
image: ""
tags: ["Emela", "Functional Programming"]
category: Development
draft: false
lang: "ja"
---

:::note
この記事は [Emela アドベントカレンダー](https://adventar.org/calendars/13437) 1日目の記事です．
:::

タイトルの通り，4ヶ月ほど前から Emela というエフェクト指向の言語を作っている．いっときモチベーションを失って放置していた期間もあったが，最近また開発を再開した．

::github{repo="emela-lang/emela"}

https://docs.emela.dev

JS / WASM / C にコンパイルでき，関数型っぽい構文に「エフェクト」という副作用を型で示す仕組みを載せている．見た目はこんな感じ．

```emela
error NotFound(id: Int) derive Show
error Invalid(reason: String) derive Show

# エフェクトは操作を宣言するインターフェース
effect Users {
  fn find(id: Int) -> User fails NotFound
}

# `fails NotFound | Invalid` と `use Users` が推論される
fn greeting(id: Int) {
  users <- Users
  if id < 0 { fail Invalid(reason: "negative id") }
  user = users.find(id)
  "Hello, #{user.name}!"
}

# NotFound だけ処理する．Invalid はそのまま呼び出し元へ伝わる
fn greeting_or_guest(id: Int) {
  greeting(id) escape {
    NotFound(_) -> "Hello, guest!"
  }
}
```

関数が「どんなエラーを起こしうるか」と「どんな副作用を使うか」は型に出る．副作用のハンドラを渡し忘れるとコンパイルエラーになる．

利用者のほとんどいない零細言語だが，言語仕様はかなり固まってきた．今はどうやって使ってもらうかを考えている．

この AI 時代になぜプログラミング言語を作るのか，どういう気持ちで向き合っているのかを書いておく．

## なぜ作っているのか

### プログラミング言語は LLM に対する最大のハーネスである

巷ではハーネスエンジニアリングというバズワードが流行っているが，エンジニアが持っている最大のハーネスはプログラミング言語ではなかったか，と思っている．

投機的な LLM の生成を，また投機的なアプローチ（プロンプトやエージェントの工夫）で底上げする「ハーネスエンジニアリング」は眉唾モノだと思っている．それより決定論的に品質を担保する方にリソースを割くべきで，進化すべきはプログラミング言語，コンパイラ，Linter の側だと考えている．

型検査は何度走らせても同じ結果を返す．LLM が書いたコードが間違っていれば，コンパイラは毎回それを指摘する．静的型付け言語や関数型言語が積み上げてきたこの強みを，Emela もそのまま引き継いでいる．

### 副作用とエラーまで型で縛りたい

型で縛れる範囲を広げたい．「エラーが起こるかどうか」と「副作用が起こるかどうか」は，書き方を工夫すれば静的に検査できる．

副作用を型で扱う研究は昔からある．Haskell のような純粋関数型言語はモナドで副作用を値として扱ってきたし，その理論から代数的エフェクトとハンドラが生まれた．Emela のエフェクトもこの流れにある．

エフェクトを扱える言語やライブラリはすでにいくつかある．Flix，Scala の ZIO，TypeScript の Effect-TS など．

### ライブラリとして後付けすると，ホスト言語の構文に縛られる

問題は，ZIO や Effect-TS がライブラリとして後付けされている点にある．エフェクトのための構文がホスト言語にないので，既存の構文を借りて表現するしかない．

Effect-TS は JavaScript の generator をハックしてエフェクトを表現している．さっきの `greeting` を Effect-TS で書くとこうなる．

```ts
class Users extends Context.Tag("Users")<
  Users,
  {
    readonly find: (id: number) => Effect.Effect<User, NotFound>;
  }
>() {}

const greeting = (id: number) =>
  Effect.gen(function* () {
    if (id < 0)
      return yield* Effect.fail(new Invalid({ reason: "negative id" }));
    const users = yield* Users;
    const user = yield* users.find(id);
    return `Hello, ${user.name}!`;
  });
```

`Effect.gen(function* () { ... })` や `yield*` は本来やりたいこととは関係のない記述だ．

実務で Effect-TS を使っていたとき，型によるコーディング支援や，LLM にとってハーネスとして働く点はとても良かった．同時に，コードのうち処理と関係ない部分の多さに圧倒されることもあった．

Flix はエフェクトを言語機能として持っているが，JVM の上で動く．ZIO を使う Scala も JVM が土台にある[^1]．

Effect-TS の開発体験はほしい．でも処理はもっと素直に追いたい．エフェクトをもっと手軽に扱える言語がほしい．そういう思いから紆余曲折あって，今の形で開発を始めた．

Emela は今のモデルの学習データにほぼ入っていないので，書き方は Skills などでコンテキストとして渡す必要がある．ここはメジャー言語に対してかなりのビハインドを背負っていると思う．

書いたコードの正しさを検証するのは決定論的な文脈であり，それはコンパイラや Linter だと思う．

LLM が慣れない構文で間違えても，コンパイルエラーとして返ってくる．

エラーの種類と副作用まで型に載っていれば，ハンドラを渡し忘れたとか `fails` に宣言していないエラーが漏れたといった間違いもコンパイル時に止まる．

学習量の差は非決定論的なコンテキストで埋めることが可能だが，検査の仕組みそのものはコンテキストだけで埋めることは不可能だろう．

## 今できること

開発が進み，Web アプリケーションを書けるぐらいには機能が揃ってきた．

```emela
@entry(Http.serve)
pub fn app(request: Request) -> Response {
  with Platform { route(request) }
}

fn route(request: Request) -> Response {
  (request.method, Request.segments(request)) match {
    (Get, ["hello", name]) -> Response.new(200, "hello, #{name}")
    (Post, ["echo"])       -> Response.new(200, request.body)
    _                      -> Response.new(404, "not found")
  }
}
```

`emela run` でローカルにサーバーが立ち，同じコードがどのランタイムでも動く．`app` はただの関数なので，テストでは `Request` を値として組み立てて直接呼べる．

標準ライブラリ（Std）にあるもの

- HTTP サーバーとクライアント
- FileSystem，Env，Clock，Random，Console
  - どれもエフェクトとして提供していて，テストでは `TestHttp` や `TestClock` などの任意の挙動をするハンドラーに差し替えられる
- Fiber によるシングルスレッド上の並行処理
- `Map`，`Set`，`State` などのデータ構造と状態
- JSON のエンコードとデコード

公式の追加パッケージ（[emela-lang/x](https://github.com/emela-lang/x)）

こっちには `std/` に入る前の検証目的でいろんなライブラリを入れている．

- `Redacted`：表示やログに出すと `<redacted>` になる型．パスワードやトークンを包む
- Cloudflare Workers 対応（試作）：Workers KV もエフェクトとして扱う

ツールチェーン

- パッケージは Pome という単位で Git リポジトリから直接取ってくる
- `emela test` でテストを走らせ，[brix](https://github.com/emela-lang/brix) で property-based testing もできる
- `emela fmt` / `emela lsp`

## 何を目指しているか

当面の目標は，Web アプリケーション開発で AI と人間の両方が読み書きしやすい言語にすること．

次はユースケースの洗い出しと，それに付随するエコシステムの整備に取り組んでいる．

まず使ってもらわないことには普及も発展もない．機能面では次の3つを中心に拡充していく．

- トークン効率のよい構文
- 構文上の驚きが少ないこと
- 型によるコーディング支援

AI フレンドリーな道具も入れたい．最近だと [Hono](https://github.com/honojs/hono) の Hono CLI のようなものを考えていたり．

あと [HACK BAR](https://hackbar.jp/) の言語カクテルに Emela が入ってくれたら嬉しい．過ぎたことを言いました．すみません．でも本気です．

## 何を目指していないか

今のところゴールではなく，今後もゴールにならないことも書いておく．

### 低レイヤ環境で高速・省メモリに動くこと

このケースなら Rust を使った方がいい．

Web アプリケーションの世界でも「Rust 以外で書くのは考えられない」「~~TS はクソ~~」といった強い主張が X の TL に定期的に流れてくる．

正直，これに「そんなわけないやろ」と腹を立てたのも作り始めたきっかけのひとつだ．Web アプリケーションを作るだけなのに，なぜメモリの都合を押し付けられなくてはならないのか．餅は餅屋である．

Emela は Web アプリケーション開発をターゲットにしているので，メモリの都合を押し付けない代わりに，メモリを富豪的に使うことを許している．富豪的プログラミング万歳！

…Rust 過激派にサビにされる前に弁明しておくと，用途を絞れば Rust は素晴らしい道具だと思っている．現に Emela のコンパイラは Rust で書いているし，セルフホストする予定も今のところない[^1]ので，これからも Rust で書き続けることになる．

### マルチスレッド処理を快適に書けること

近年の Web アプリケーションはほとんどが軽量なコンテナの中で動いていて，負荷はコンテナの数を増やしてさばく．I/O 待ちが中心の処理ならシングルスレッドのイベントループで足りることは，Node.js が示している．

Web アプリケーションが遅くなる原因の9割以上は I/O，つまり DB や外部通信の待ちだと考えている．だとすると，マルチスレッドで処理を速くしてもあまり効かないどころか，処理を不必要に複雑にしてしまう．

なので Emela は，できる限りシングルスレッドで処理できるように作っている．

## 開発について

基本的には私が満足するまで開発を続ける．今アクティブに動いているコントリビュータは私を含めて3，4人いて，WASM 対応や，C ランタイムとそれに関わるコンパイラのバグ修正，新規構文やプロポーザルを出したりしてくれている．ありがたい限りである．

開発の相談や Emela の使い方の話は [Discord コミュニティ](https://discord.gg/CmDmFJfbQ2)，または VRChat 上の技術・学術コミュニティのあちこちでしている．Emela を使ってみたい人，開発そのものに興味がある人はぜひ来てほしい．

使ってみて気づいたこと，足りない機能，明らかにおかしい動作は [GitHub の Issue](https://github.com/emela-lang/emela/issues) に投げてほしい．直接 PR を送ってもらっても構わない．

[^1]: 性能確認や構文のイケてなさを確認するために試作セルフホストをやったりはしている
