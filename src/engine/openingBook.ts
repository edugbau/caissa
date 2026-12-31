/**
 * Compact, CC0-compatible offline ECO opening book (A00–E99).
 * Matches played SAN move sequences from the standard starting position
 * to determine exact `bookPlies`, ECO code, and opening name without any
 * network calls or external runtime dependencies.
 */

export interface OpeningMatch {
  eco: string;
  name: string;
  bookPlies: number;
}

interface OpeningLineEntry {
  eco: string;
  name: string;
  moves: string;
}

const OPENING_LINES: readonly OpeningLineEntry[] = [
  // A00–A39: Flank Openings
  { eco: 'A00', name: 'Hungarian Opening', moves: 'g3' },
  { eco: 'A00', name: "Anderssen's Opening", moves: 'a3' },
  { eco: 'A00', name: 'Polish Opening', moves: 'b4' },
  { eco: 'A01', name: 'Nimzowitsch-Larsen Attack', moves: 'b3' },
  { eco: 'A02', name: "Bird's Opening", moves: 'f4' },
  { eco: 'A03', name: "Bird's Opening: Dutch Variation", moves: 'f4 d5' },
  { eco: 'A04', name: 'Réti Opening', moves: 'Nf3' },
  { eco: 'A06', name: 'Réti Opening', moves: 'Nf3 d5' },
  { eco: 'A07', name: "King's Indian Attack", moves: 'Nf3 d5 g3' },
  { eco: 'A09', name: 'Réti Opening: Advance Variation', moves: 'Nf3 d5 c4' },
  { eco: 'A10', name: 'English Opening', moves: 'c4' },
  { eco: 'A13', name: 'English Opening: Agincourt Defense', moves: 'c4 e6' },
  { eco: 'A15', name: 'English Opening: Anglo-Indian Defense', moves: 'c4 Nf6' },
  { eco: 'A20', name: 'English Opening: Reversed Sicilian', moves: 'c4 e5' },
  { eco: 'A22', name: 'English Opening: Two Knights', moves: 'c4 e5 Nc3 Nf6' },
  { eco: 'A28', name: 'English Opening: Four Knights', moves: 'c4 e5 Nc3 Nf6 Nf3 Nc6' },
  { eco: 'A30', name: 'English Opening: Symmetrical Variation', moves: 'c4 c5' },
  { eco: 'A34', name: 'English Opening: Symmetrical Four Knights', moves: 'c4 c5 Nc3 Nc6 Nf3 Nf6' },

  // A40–A99: Queen's Pawn Irregular, Benoni, Dutch
  { eco: 'A40', name: "Queen's Pawn Game", moves: 'd4' },
  { eco: 'A43', name: 'Old Benoni Defense', moves: 'd4 c5' },
  { eco: 'A45', name: 'Trompowsky Attack', moves: 'd4 Nf6 Bg5' },
  { eco: 'A46', name: "Queen's Pawn: Torre Attack", moves: 'd4 Nf6 Nf3 e6 Bg5' },
  { eco: 'A48', name: 'London System', moves: 'd4 Nf6 Nf3 g6 Bf4' },
  { eco: 'A50', name: 'Indian Defense', moves: 'd4 Nf6 c4' },
  { eco: 'A52', name: 'Budapest Gambit', moves: 'd4 Nf6 c4 e5' },
  { eco: 'A53', name: 'Old Indian Defense', moves: 'd4 Nf6 c4 d6' },
  { eco: 'A56', name: 'Benoni Defense', moves: 'd4 Nf6 c4 c5 d5' },
  { eco: 'A57', name: 'Benko Gambit', moves: 'd4 Nf6 c4 c5 d5 b5' },
  { eco: 'A60', name: 'Modern Benoni', moves: 'd4 Nf6 c4 c5 d5 e6 Nc3 exd5 cxd5 d6' },
  { eco: 'A80', name: 'Dutch Defense', moves: 'd4 f5' },
  { eco: 'A85', name: 'Dutch Defense: Classical', moves: 'd4 f5 c4 Nf6 Nc3 e6' },
  { eco: 'A87', name: 'Dutch Defense: Leningrad', moves: 'd4 f5 c4 Nf6 g3 g6 Bg2 Bg7 Nf3 O-O' },
  { eco: 'A90', name: 'Dutch Defense: Stonewall', moves: 'd4 f5 c4 Nf6 g3 e6 Bg2 d5' },

  // B00–B19: Semi-Open Games (Scandinavian, Alekhine, Pirc, Modern, Caro-Kann)
  { eco: 'B00', name: "King's Pawn Game", moves: 'e4' },
  { eco: 'B01', name: 'Scandinavian Defense', moves: 'e4 d5' },
  { eco: 'B01', name: 'Scandinavian Defense: Mieses-Kotrc', moves: 'e4 d5 exd5 Qxd5 Nc3 Qa5' },
  { eco: 'B01', name: 'Scandinavian Defense: Modern', moves: 'e4 d5 exd5 Nf6' },
  { eco: 'B02', name: "Alekhine's Defense", moves: 'e4 Nf6' },
  { eco: 'B03', name: "Alekhine's Defense: Four Pawns Attack", moves: 'e4 Nf6 e5 Nd5 d4 d6 c4 Nb6 f4' },
  { eco: 'B06', name: 'Modern Defense', moves: 'e4 g6 d4 Bg7' },
  { eco: 'B07', name: 'Pirc Defense', moves: 'e4 d6 d4 Nf6 Nc3 g6' },
  { eco: 'B09', name: 'Pirc Defense: Austrian Attack', moves: 'e4 d6 d4 Nf6 Nc3 g6 f4 Bg7 Nf3' },
  { eco: 'B10', name: 'Caro-Kann Defense', moves: 'e4 c6' },
  { eco: 'B12', name: 'Caro-Kann Defense: Advance Variation', moves: 'e4 c6 d4 d5 e5 Bf5' },
  { eco: 'B12', name: 'Caro-Kann Defense: Tal Variation', moves: 'e4 c6 d4 d5 e5 Bf5 h4' },
  { eco: 'B13', name: 'Caro-Kann Defense: Exchange Variation', moves: 'e4 c6 d4 d5 exd5 cxd5' },
  { eco: 'B14', name: 'Caro-Kann Defense: Panov Attack', moves: 'e4 c6 d4 d5 exd5 cxd5 c4 Nf6 Nc3' },
  { eco: 'B15', name: 'Caro-Kann Defense: Tartakower', moves: 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nf6 Nxf6+ exf6' },
  { eco: 'B17', name: 'Caro-Kann Defense: Karpov Variation', moves: 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Nd7' },
  { eco: 'B18', name: 'Caro-Kann Defense: Classical Variation', moves: 'e4 c6 d4 d5 Nc3 dxe4 Nxe4 Bf5' },

  // B20–B99: Sicilian Defense
  { eco: 'B20', name: 'Sicilian Defense', moves: 'e4 c5' },
  { eco: 'B21', name: 'Sicilian Defense: Smith-Morra Gambit', moves: 'e4 c5 d4 cxd4 c3' },
  { eco: 'B22', name: 'Sicilian Defense: Alapin Variation', moves: 'e4 c5 c3' },
  { eco: 'B22', name: 'Sicilian Defense: Alapin Variation', moves: 'e4 c5 c3 Nf6 e5 Nd5 d4 cxd4' },
  { eco: 'B23', name: 'Sicilian Defense: Closed', moves: 'e4 c5 Nc3 Nc6' },
  { eco: 'B23', name: 'Sicilian Defense: Grand Prix Attack', moves: 'e4 c5 Nc3 Nc6 f4' },
  { eco: 'B27', name: 'Sicilian Defense: Hyperaccelerated Dragon', moves: 'e4 c5 Nf3 g6 d4 cxd4 Nxd4 Bg7' },
  { eco: 'B30', name: 'Sicilian Defense: Rossolimo Variation', moves: 'e4 c5 Nf3 Nc6 Bb5' },
  { eco: 'B32', name: 'Sicilian Defense: Open', moves: 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4' },
  { eco: 'B33', name: 'Sicilian Defense: Sveshnikov Variation', moves: 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 Nf6 Nc3 e5' },
  { eco: 'B35', name: 'Sicilian Defense: Accelerated Dragon', moves: 'e4 c5 Nf3 Nc6 d4 cxd4 Nxd4 g6 Nc3 Bg7' },
  { eco: 'B40', name: 'Sicilian Defense: French Variation', moves: 'e4 c5 Nf3 e6 d4 cxd4 Nxd4' },
  { eco: 'B42', name: 'Sicilian Defense: Kan Variation', moves: 'e4 c5 Nf3 e6 d4 cxd4 Nxd4 a6' },
  { eco: 'B45', name: 'Sicilian Defense: Taimanov Variation', moves: 'e4 c5 Nf3 e6 d4 cxd4 Nxd4 Nc6' },
  { eco: 'B50', name: 'Sicilian Defense: Modern Variations', moves: 'e4 c5 Nf3 d6' },
  { eco: 'B51', name: 'Sicilian Defense: Moscow Variation', moves: 'e4 c5 Nf3 d6 Bb5+' },
  { eco: 'B54', name: 'Sicilian Defense: Open', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3' },
  { eco: 'B56', name: 'Sicilian Defense: Classical Variation', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 Nc6' },
  { eco: 'B70', name: 'Sicilian Defense: Dragon Variation', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6' },
  { eco: 'B76', name: 'Sicilian Defense: Dragon Yugoslav Attack', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 g6 Be3 Bg7 f3 O-O Qd2 Nc6' },
  { eco: 'B80', name: 'Sicilian Defense: Scheveningen Variation', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 e6' },
  { eco: 'B90', name: 'Sicilian Defense: Najdorf Variation', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6' },
  { eco: 'B92', name: 'Sicilian Defense: Najdorf Opocensky', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be2 e5' },
  { eco: 'B96', name: 'Sicilian Defense: Najdorf English Attack', moves: 'e4 c5 Nf3 d6 d4 cxd4 Nxd4 Nf6 Nc3 a6 Be3 e5 Nb3 Be6 f3' },

  // C00–C19: French Defense
  { eco: 'C00', name: 'French Defense', moves: 'e4 e6' },
  { eco: 'C01', name: 'French Defense: Exchange Variation', moves: 'e4 e6 d4 d5 exd5 exd5' },
  { eco: 'C02', name: 'French Defense: Advance Variation', moves: 'e4 e6 d4 d5 e5 c5 c3 Nc6 Nf3' },
  { eco: 'C03', name: 'French Defense: Tarrasch Variation', moves: 'e4 e6 d4 d5 Nd2' },
  { eco: 'C05', name: 'French Defense: Tarrasch Closed', moves: 'e4 e6 d4 d5 Nd2 Nf6 e5 Nfd7' },
  { eco: 'C07', name: 'French Defense: Tarrasch Open', moves: 'e4 e6 d4 d5 Nd2 c5 exd5 Qxd5' },
  { eco: 'C10', name: 'French Defense: Rubinstein Variation', moves: 'e4 e6 d4 d5 Nc3 dxe4 Nxe4' },
  { eco: 'C11', name: 'French Defense: Classical Variation', moves: 'e4 e6 d4 d5 Nc3 Nf6 e5 Nfd7' },
  { eco: 'C15', name: 'French Defense: Winawer Variation', moves: 'e4 e6 d4 d5 Nc3 Bb4' },
  { eco: 'C18', name: 'French Defense: Winawer Advance', moves: 'e4 e6 d4 d5 Nc3 Bb4 e5 c5 a3 Bxc3+ bxc3' },

  // C20–C99: Open Games (1. e4 e5)
  { eco: 'C20', name: "King's Pawn Game", moves: 'e4 e5' },
  { eco: 'C21', name: 'Center Game', moves: 'e4 e5 d4 exd4' },
  { eco: 'C23', name: "Bishop's Opening", moves: 'e4 e5 Bc4' },
  { eco: 'C25', name: 'Vienna Game', moves: 'e4 e5 Nc3' },
  { eco: 'C26', name: 'Vienna Game: Falkbeer Variation', moves: 'e4 e5 Nc3 Nf6' },
  { eco: 'C29', name: 'Vienna Gambit', moves: 'e4 e5 Nc3 Nf6 f4 d5' },
  { eco: 'C30', name: "King's Gambit", moves: 'e4 e5 f4' },
  { eco: 'C33', name: "King's Gambit Accepted", moves: 'e4 e5 f4 exf4' },
  { eco: 'C40', name: "King's Knight Opening", moves: 'e4 e5 Nf3' },
  { eco: 'C41', name: 'Philidor Defense', moves: 'e4 e5 Nf3 d6 d4' },
  { eco: 'C42', name: "Petrov's Defense", moves: 'e4 e5 Nf3 Nf6' },
  { eco: 'C42', name: "Petrov's Defense: Classical Attack", moves: 'e4 e5 Nf3 Nf6 Nxe5 d6 Nf3 Nxe4 d4 d5' },
  { eco: 'C44', name: 'Scotch Game', moves: 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4' },
  { eco: 'C45', name: 'Scotch Game: Classical Variation', moves: 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Bc5' },
  { eco: 'C45', name: 'Scotch Game: Schmidt Variation', moves: 'e4 e5 Nf3 Nc6 d4 exd4 Nxd4 Nf6' },
  { eco: 'C46', name: 'Three Knights Opening', moves: 'e4 e5 Nf3 Nc6 Nc3' },
  { eco: 'C47', name: 'Four Knights Game', moves: 'e4 e5 Nf3 Nc6 Nc3 Nf6' },
  { eco: 'C48', name: 'Four Knights Game: Spanish Variation', moves: 'e4 e5 Nf3 Nc6 Nc3 Nf6 Bb5' },
  { eco: 'C50', name: 'Italian Game', moves: 'e4 e5 Nf3 Nc6 Bc4' },
  { eco: 'C50', name: 'Italian Game: Giuoco Piano', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5' },
  { eco: 'C50', name: 'Italian Game: Giuoco Pianissimo', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 d3 Nf6 c3 d6' },
  { eco: 'C51', name: 'Evans Gambit', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 b4 Bxb4 c3' },
  { eco: 'C54', name: 'Italian Game: Classical Variation', moves: 'e4 e5 Nf3 Nc6 Bc4 Bc5 c3 Nf6 d4 exd4 cxd4 Bb4+ Bd2' },
  { eco: 'C55', name: 'Italian Game: Two Knights Defense', moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6' },
  { eco: 'C57', name: 'Italian Game: Fried Liver / Knight Attack', moves: 'e4 e5 Nf3 Nc6 Bc4 Nf6 Ng5 d5 exd5 Na5' },
  { eco: 'C60', name: 'Ruy Lopez', moves: 'e4 e5 Nf3 Nc6 Bb5' },
  { eco: 'C65', name: 'Ruy Lopez: Berlin Defense', moves: 'e4 e5 Nf3 Nc6 Bb5 Nf6 O-O Nxe4' },
  { eco: 'C68', name: 'Ruy Lopez: Exchange Variation', moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Bxc6 dxc6' },
  { eco: 'C70', name: 'Ruy Lopez: Morphy Defense', moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4' },
  { eco: 'C78', name: 'Ruy Lopez: Morphy Defense', moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O' },
  { eco: 'C80', name: 'Ruy Lopez: Open Variation', moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Nxe4' },
  { eco: 'C84', name: 'Ruy Lopez: Closed Variation', moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 d6 c3 O-O' },
  { eco: 'C89', name: 'Ruy Lopez: Marshall Attack', moves: 'e4 e5 Nf3 Nc6 Bb5 a6 Ba4 Nf6 O-O Be7 Re1 b5 Bb3 O-O c3 d5' },

  // D00–D99: Closed Games & Semi-Closed (Queen's Gambit, Slav, London, Grunfeld)
  { eco: 'D00', name: "Queen's Pawn Game", moves: 'd4 d5' },
  { eco: 'D02', name: 'London System', moves: 'd4 d5 Nf3 Nf6 Bf4' },
  { eco: 'D02', name: 'London System', moves: 'd4 d5 Bf4 Nf6 e3 c5 c3' },
  { eco: 'D05', name: 'Colle System', moves: 'd4 d5 Nf3 Nf6 e3 e6 Bd3 c5 c3' },
  { eco: 'D06', name: "Queen's Gambit", moves: 'd4 d5 c4' },
  { eco: 'D10', name: 'Slav Defense', moves: 'd4 d5 c4 c6' },
  { eco: 'D11', name: 'Slav Defense: Modern Line', moves: 'd4 d5 c4 c6 Nf3 Nf6' },
  { eco: 'D13', name: 'Slav Defense: Exchange Variation', moves: 'd4 d5 c4 c6 Nf3 Nf6 cxd5 cxd5' },
  { eco: 'D15', name: 'Slav Defense: Main Line', moves: 'd4 d5 c4 c6 Nf3 Nf6 Nc3 dxc4 a4 Bf5' },
  { eco: 'D20', name: "Queen's Gambit Accepted", moves: 'd4 d5 c4 dxc4' },
  { eco: 'D27', name: "Queen's Gambit Accepted: Classical", moves: 'd4 d5 c4 dxc4 Nf3 Nf6 e3 e6 Bxc4 c5 O-O a6' },
  { eco: 'D30', name: "Queen's Gambit Declined", moves: 'd4 d5 c4 e6' },
  { eco: 'D31', name: "Queen's Gambit Declined: Semi-Slav", moves: 'd4 d5 c4 e6 Nc3 c6 Nf3 Nf6' },
  { eco: 'D35', name: "Queen's Gambit Declined: Exchange Variation", moves: 'd4 d5 c4 e6 Nc3 Nf6 cxd5 exd5 Bg5' },
  { eco: 'D37', name: "Queen's Gambit Declined: Classical", moves: 'd4 d5 c4 e6 Nc3 Nf6 Nf3 Be7 Bf4' },
  { eco: 'D45', name: 'Semi-Slav Defense', moves: 'd4 d5 c4 c6 Nf3 Nf6 Nc3 e6 e3 Nbd7' },
  { eco: 'D50', name: "Queen's Gambit Declined: Modern", moves: 'd4 d5 c4 e6 Nc3 Nf6 Bg5 Be7 e3 O-O Nf3' },
  { eco: 'D80', name: 'Grünfeld Defense', moves: 'd4 Nf6 c4 g6 Nc3 d5' },
  { eco: 'D85', name: 'Grünfeld Defense: Exchange Variation', moves: 'd4 Nf6 c4 g6 Nc3 d5 cxd5 Nxd5 e4 Nxc3 bxc3 Bg7' },

  // E00–E99: Indian Defenses (Catalan, Nimzo-Indian, Queen's Indian, King's Indian)
  { eco: 'E00', name: 'Catalan Opening', moves: 'd4 Nf6 c4 e6 g3' },
  { eco: 'E04', name: 'Catalan Opening: Open', moves: 'd4 Nf6 c4 e6 g3 d5 Bg2 dxc4 Nf3' },
  { eco: 'E06', name: 'Catalan Opening: Closed', moves: 'd4 Nf6 c4 e6 g3 d5 Bg2 Be7 Nf3 O-O O-O' },
  { eco: 'E11', name: 'Bogo-Indian Defense', moves: 'd4 Nf6 c4 e6 Nf3 Bb4+' },
  { eco: 'E12', name: "Queen's Indian Defense", moves: 'd4 Nf6 c4 e6 Nf3 b6' },
  { eco: 'E15', name: "Queen's Indian Defense: Fianchetto", moves: 'd4 Nf6 c4 e6 Nf3 b6 g3 Ba6 b3' },
  { eco: 'E20', name: 'Nimzo-Indian Defense', moves: 'd4 Nf6 c4 e6 Nc3 Bb4' },
  { eco: 'E32', name: 'Nimzo-Indian Defense: Classical', moves: 'd4 Nf6 c4 e6 Nc3 Bb4 Qc2' },
  { eco: 'E46', name: 'Nimzo-Indian Defense: Rubinstein', moves: 'd4 Nf6 c4 e6 Nc3 Bb4 e3 O-O' },
  { eco: 'E60', name: "King's Indian Defense", moves: 'd4 Nf6 c4 g6' },
  { eco: 'E61', name: "King's Indian Defense", moves: 'd4 Nf6 c4 g6 Nc3 Bg7' },
  { eco: 'E62', name: "King's Indian Defense: Fianchetto", moves: 'd4 Nf6 c4 g6 Nc3 Bg7 Nf3 d6 g3 O-O Bg2' },
  { eco: 'E70', name: "King's Indian Defense: Classical", moves: 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 Nf3 O-O Be2 e5' },
  { eco: 'E76', name: "King's Indian Defense: Four Pawns Attack", moves: 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f4 O-O Nf3' },
  { eco: 'E80', name: "King's Indian Defense: Sämisch Variation", moves: 'd4 Nf6 c4 g6 Nc3 Bg7 e4 d6 f3' },
];

interface TrieNode {
  children: Map<string, TrieNode>;
  entry?: { eco: string; name: string };
}

function buildOpeningTrie(): TrieNode {
  const root: TrieNode = { children: new Map() };
  for (const line of OPENING_LINES) {
    const tokens = line.moves.split(/\s+/).filter(Boolean);
    let node = root;
    for (const san of tokens) {
      let next = node.children.get(san);
      if (!next) {
        next = { children: new Map() };
        node.children.set(san, next);
      }
      node = next;
    }
    node.entry = { eco: line.eco, name: line.name };
  }
  return root;
}

const OPENING_TRIE = buildOpeningTrie();

const STANDARD_START_PLACEMENT = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR';

export function isStandardStartFen(fen?: string): boolean {
  if (!fen) return true;
  return fen.trim().startsWith(STANDARD_START_PLACEMENT);
}

/**
 * Find the deepest matching opening line in our local CC0 ECO book.
 * Returns `{ eco, name, bookPlies }` where `bookPlies` is the number of
 * consecutive plies from ply 1 that remain inside known opening theory.
 */
export function detectOpeningFromMoves(
  sanMoves: readonly string[],
  initialFen?: string
): OpeningMatch | null {
  if (!isStandardStartFen(initialFen) || sanMoves.length === 0) return null;

  let node: TrieNode = OPENING_TRIE;
  let lastNamed: { eco: string; name: string; ply: number } | null = null;
  let deepestBookPly = 0;

  for (let i = 0; i < sanMoves.length; i++) {
    const san = sanMoves[i];
    const next: TrieNode | undefined = node.children.get(san);
    if (!next) break;
    node = next;
    deepestBookPly = i + 1;
    if (node.entry) {
      lastNamed = { eco: node.entry.eco, name: node.entry.name, ply: i + 1 };
    }
  }

  if (!lastNamed) return null;
  return {
    eco: lastNamed.eco,
    name: lastNamed.name,
    bookPlies: deepestBookPly,
  };
}
