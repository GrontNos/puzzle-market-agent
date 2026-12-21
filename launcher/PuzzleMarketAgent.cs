using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.IO;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Windows.Forms;

namespace PuzzleMarketLauncher
{
    internal static class NativeMethods
    {
        [DllImport("user32.dll")]
        internal static extern bool SetProcessDPIAware();
    }

    internal enum AgentAnimState
    {
        Booting,
        CrawlingStore,
        AnalyzingAi,
        GeneratingReport,
        SendingNotify,
        Completed,
        Stopped,
        Error
    }

    internal sealed class CyberPixelStage : Control
    {
        private readonly Timer _animTimer;
        private int _tick;
        private AgentAnimState _state = AgentAnimState.Booting;
        private string _actionTitle = "Đang khởi động lõi AI Agent...";
        private string _subBadge = "SYSTEM BOOT";

        // 16x16 pixel cyber-agent sprites
        // Legend:
        //  . = transparent   H = helmet shell   S = helmet highlight
        //  O = dark outline  V = neon visor     E = visor bright eye/pixel
        //  B = tech jacket   D = jacket dark    A = accent trim/antenna
        //  G = glove/boot    K = hover glow
        private static readonly string[] SpriteRunA = new string[]
        {
            ".......AA.......",
            ".......AA.......",
            ".....OOOOOO.....",
            "....OSSSSSSO....",
            "...OHHHHHHHHO...",
            "...OOVVVVVVOO...",
            "...OOVEVVEVOO...",
            "...OOVVVVVVOO...",
            "....OOHHHHOO....",
            ".....OAAAOO.....",
            "...OOBBBBBBBO...",
            "..OOBDBABABDO...",
            "..GG.OBBBBBO.GG.",
            ".....OBO.OBO....",
            "....OGO...OGO...",
            "....KKK...KKK..."
        };

        private static readonly string[] SpriteRunB = new string[]
        {
            ".......AA.......",
            "......AA........",
            ".....OOOOOO.....",
            "....OSSSSSSO....",
            "...OHHHHHHHHO...",
            "...OOVVVVVVOO...",
            "...OOVEVVEVOO...",
            "...OOVVVVVVOO...",
            "....OOHHHHOO....",
            ".....OAAAOO.....",
            "..OOOBBBBBBBO...",
            "..GGBDBABABDOO..",
            ".....OBBBBBO.GG.",
            "....OBO...OBO...",
            "...OGO.....OGO..",
            "...KKK.....KKK.."
        };

        private static readonly string[] SpriteHoverA = new string[]
        {
            ".......AA.......",
            ".......AA.......",
            ".....OOOOOO.....",
            "....OSSSSSSO....",
            "...OHHHHHHHHO...",
            "...OOVVVVVVOO...",
            "...OOVEVVEVOO...",
            "...OOVVVVVVOO...",
            "....OOHHHHOO....",
            "....OOAAAOOO....",
            "...OBBBBBBBGG...",
            "..GGOBABABBO....",
            "....OBBBBBBO....",
            "....OBO..OBO....",
            "....OGO..OGO....",
            "....KKK..KKK...."
        };

        private static readonly string[] SpriteHoverB = new string[]
        {
            "......AAA.......",
            ".......AA.......",
            ".....OOOOOO.....",
            "....OSSSSSSO....",
            "...OHHHHHHHHO...",
            "...OOVVVVVVOO...",
            "...OOVEVVEVOO...",
            "...OOVVVVVVOO...",
            "....OOHHHHOO....",
            "....OOAAAOOO....",
            "..GGOBBBBBBO....",
            "....OBABABBGG...",
            "....OBBBBBBO....",
            "....OBO..OBO....",
            "....OGO..OGO....",
            ".....KK..KK....."
        };

        private static readonly string[] SpriteTypeA = new string[]
        {
            ".......AA.......",
            ".......AA.......",
            ".....OOOOOO.....",
            "....OSSSSSSO....",
            "...OHHHHHHHHO...",
            "...OOVVVVVVOO...",
            "...OOVEVVEVOO...",
            "...OOVVVVVVOO...",
            "....OOHHHHOO....",
            ".....OAAAOO.....",
            "...OOBBBBBBO....",
            "...OBDBABABBGG..",
            "...OGOBBBBBO....",
            "....OBO..OBO....",
            "....OGO..OGO....",
            "....KKK..KKK...."
        };

        private static readonly string[] SpriteTypeB = new string[]
        {
            ".......AA.......",
            ".......AA.......",
            ".....OOOOOO.....",
            "....OSSSSSSO....",
            "...OHHHHHHHHO...",
            "...OOVVVVVVOO...",
            "...OOVEVVEVOO...",
            "...OOVVVVVVOO...",
            "....OOHHHHOO....",
            ".....OAAAOO.....",
            "...OOBBBBBBGG...",
            "...OBDBABABBO...",
            "...OGOBBBBBO....",
            "....OBO..OBO....",
            "....OGO..OGO....",
            ".....KK..KK....."
        };

        private static readonly string[] SpriteVictoryA = new string[]
        {
            "..GG...AA...GG..",
            "..OO...AA...OO..",
            "...OO.OOOO.OO...",
            "...OSSSSSSSSO...",
            "...OHHHHHHHHO...",
            "...OOVVVVVVOO...",
            "...OOVE..EVOO...",
            "...OOVVVVVVOO...",
            "....OOHHHHOO....",
            ".....OAAAOO.....",
            "....OBBBBBBO....",
            "....OBABABBO....",
            "....OBBBBBBO....",
            "....OBO..OBO....",
            "...OGO....OGO...",
            "...KKK....KKK..."
        };

        private static readonly string[] SpriteVictoryB = new string[]
        {
            "...GG..AA..GG...",
            "...OO..AA..OO...",
            "....OOOOOOOO....",
            "...OSSSSSSSSO...",
            "...OHHHHHHHHO...",
            "...OOVVVVVVOO...",
            "...OOE.VV.EOO...",
            "...OOVVVVVVOO...",
            "....OOHHHHOO....",
            ".....OAAAOO.....",
            "....OBBBBBBO....",
            "....OBABABBO....",
            "....OBBBBBBO....",
            ".....OB..BO.....",
            "....OGO..OGO....",
            "....KKK..KKK...."
        };

        private static readonly string[] SpriteSleep = new string[]
        {
            "................",
            ".......AA.......",
            ".....OOOOOO.....",
            "....OSSSSSSO....",
            "...OHHHHHHHHO...",
            "...OOVVVVVVOO...",
            "...OOEVVVVE.O...",
            "...OOVVVVVVOO...",
            "....OOHHHHOO....",
            ".....OAAAOO.....",
            "...OOBBBBBBO....",
            "..OOBDBABABDO...",
            "..GG.OBBBBBO.GG.",
            "....OBO..OBO....",
            "....OGO..OGO....",
            "................"
        };

        // Props (pixel grids)
        private static readonly string[] PropStoreCube = new string[]
        {
            "..OOOOOO..",
            ".OAAAAAAO.",
            "OAAWWWWAAO",
            "OAWAAAAWAO",
            "OAAWWWWAAO",
            "OAAAAAAAAO",
            ".OAAVVAAO.",
            "..OOOOOO.."
        };

        private static readonly string[] PropBrainCore = new string[]
        {
            "...AAAA...",
            ".AAVEEVAA.",
            "AVEWWWWVEA",
            "AEWAAAAWEA",
            "AVEWWWWVEA",
            ".AAVEEVAA.",
            "...AAAA..."
        };

        private static readonly string[] PropSatellite = new string[]
        {
            "AA......AA",
            "AA..OO..AA",
            "VV.OSSO.VV",
            "VV.OVVO.VV",
            "AA..OO..AA",
            "AA..AA..AA",
            "....VV...."
        };

        private static readonly string[] PropDoc = new string[]
        {
            "OOOOOO..",
            "OWWWWOO.",
            "OWAAAWWO",
            "OWWWWWWO",
            "OWVVVWWO",
            "OWWWWWWO",
            "OWAAAWWO",
            "OWWWWWWO",
            "OOOOOOOO"
        };

        private static readonly int[] StarX = new int[] { 24, 68, 118, 174, 232, 290, 344, 410, 468, 520, 578, 635, 700, 760, 825, 875 };
        private static readonly int[] StarY = new int[] { 14, 28, 12, 34, 18, 26, 10, 32, 16, 22, 12, 29, 15, 24, 11, 30 };

        public CyberPixelStage()
        {
            SetStyle(
                ControlStyles.UserPaint |
                ControlStyles.AllPaintingInWmPaint |
                ControlStyles.OptimizedDoubleBuffer |
                ControlStyles.ResizeRedraw,
                true
            );
            Height = 136;
            BackColor = Color.FromArgb(7, 13, 31);

            _animTimer = new Timer();
            _animTimer.Interval = 110;
            _animTimer.Tick += delegate
            {
                _tick++;
                Invalidate();
            };
            _animTimer.Start();
        }

        public void SetState(AgentAnimState state, string actionTitle, string subBadge)
        {
            _state = state;
            if (!string.IsNullOrEmpty(actionTitle)) _actionTitle = actionTitle;
            if (!string.IsNullOrEmpty(subBadge)) _subBadge = subBadge;
            Invalidate();
        }

        protected override void Dispose(bool disposing)
        {
            if (disposing && _animTimer != null)
            {
                _animTimer.Stop();
                _animTimer.Dispose();
            }
            base.Dispose(disposing);
        }

        private Color GetAccentColor()
        {
            switch (_state)
            {
                case AgentAnimState.CrawlingStore: return Color.FromArgb(34, 211, 238);
                case AgentAnimState.AnalyzingAi: return Color.FromArgb(192, 132, 252);
                case AgentAnimState.GeneratingReport: return Color.FromArgb(52, 211, 153);
                case AgentAnimState.SendingNotify: return Color.FromArgb(56, 189, 248);
                case AgentAnimState.Completed: return Color.FromArgb(16, 185, 129);
                case AgentAnimState.Stopped: return Color.FromArgb(245, 158, 11);
                case AgentAnimState.Error: return Color.FromArgb(248, 113, 113);
                default: return Color.FromArgb(56, 189, 248);
            }
        }

        private Color GetSecondaryColor()
        {
            switch (_state)
            {
                case AgentAnimState.CrawlingStore: return Color.FromArgb(16, 185, 129);
                case AgentAnimState.AnalyzingAi: return Color.FromArgb(244, 114, 182);
                case AgentAnimState.GeneratingReport: return Color.FromArgb(56, 189, 248);
                case AgentAnimState.SendingNotify: return Color.FromArgb(52, 211, 153);
                case AgentAnimState.Completed: return Color.FromArgb(250, 204, 21);
                case AgentAnimState.Stopped: return Color.FromArgb(148, 163, 184);
                case AgentAnimState.Error: return Color.FromArgb(251, 146, 60);
                default: return Color.FromArgb(129, 140, 248);
            }
        }

        private string GetStateCode()
        {
            switch (_state)
            {
                case AgentAnimState.Booting: return "SYSTEM BOOT";
                case AgentAnimState.CrawlingStore: return "SCANNING STORE";
                case AgentAnimState.AnalyzingAi: return "NEURAL AI LINK";
                case AgentAnimState.GeneratingReport: return "COMPILING REPORT";
                case AgentAnimState.SendingNotify: return "UPLINK DISPATCH";
                case AgentAnimState.Completed: return "MISSION COMPLETE";
                case AgentAnimState.Stopped: return "STANDBY MODE";
                case AgentAnimState.Error: return "ALERT // FAULT";
                default: return "LIVE AGENT";
            }
        }

        private Dictionary<char, Color> BuildAgentPalette(Color accent, Color secondary)
        {
            Color visor = (_state == AgentAnimState.Error && (_tick % 2 == 0))
                ? Color.FromArgb(255, 200, 200)
                : accent;
            Color eye = (_state == AgentAnimState.Stopped)
                ? Color.FromArgb(120, 120, 140)
                : Color.FromArgb(248, 250, 252);

            Dictionary<char, Color> pal = new Dictionary<char, Color>();
            pal['O'] = Color.FromArgb(12, 18, 36);
            pal['H'] = Color.FromArgb(203, 213, 225);
            pal['S'] = Color.FromArgb(241, 245, 249);
            pal['V'] = visor;
            pal['E'] = eye;
            pal['B'] = Color.FromArgb(51, 65, 85);
            pal['D'] = Color.FromArgb(30, 41, 59);
            pal['A'] = secondary;
            pal['G'] = Color.FromArgb(100, 116, 139);
            pal['K'] = (_tick % 2 == 0) ? accent : secondary;
            pal['W'] = Color.FromArgb(248, 250, 252);
            return pal;
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            int w = Width;
            int h = Height;
            if (w <= 20 || h <= 20) return;

            Color accent = GetAccentColor();
            Color secondary = GetSecondaryColor();

            // 1. Deep sci-fi gradient backdrop
            using (LinearGradientBrush bgBrush = new LinearGradientBrush(
                new Rectangle(0, 0, w, h),
                Color.FromArgb(5, 10, 24),
                Color.FromArgb(13, 22, 46),
                LinearGradientMode.Vertical))
            {
                g.FillRectangle(bgBrush, 0, 0, w, h);
            }

            // 2. Twinkling pixel stars
            g.SmoothingMode = SmoothingMode.None;
            g.PixelOffsetMode = PixelOffsetMode.Half;
            for (int i = 0; i < StarX.Length; i++)
            {
                int sx = StarX[i] % Math.Max(40, w - 16);
                int sy = StarY[i];
                int phase = (_tick + i * 3) % 8;
                int alpha = phase < 2 ? 220 : (phase < 5 ? 110 : 50);
                Color starCol = (i % 4 == 0)
                    ? Color.FromArgb(alpha, accent.R, accent.G, accent.B)
                    : Color.FromArgb(alpha, 226, 232, 240);
                using (SolidBrush sb = new SolidBrush(starCol))
                {
                    int size = (phase == 0) ? 3 : 2;
                    g.FillRectangle(sb, sx, sy, size, size);
                }
            }

            // 3. Futuristic scrolling neon perspective floor grid
            int horizonY = h - 34;
            using (Pen horizonPen = new Pen(Color.FromArgb(110, accent.R, accent.G, accent.B), 1f))
            {
                g.DrawLine(horizonPen, 0, horizonY, w, horizonY);
            }

            int gridSpeed = (_state == AgentAnimState.Stopped) ? 0 : 4;
            int offsetX = (_tick * gridSpeed) % 36;
            using (Pen gridPen = new Pen(Color.FromArgb(42, accent.R, accent.G, accent.B), 1f))
            {
                // Horizontal perspective lines
                g.DrawLine(gridPen, 0, horizonY + 8, w, horizonY + 8);
                g.DrawLine(gridPen, 0, horizonY + 19, w, horizonY + 19);
                g.DrawLine(gridPen, 0, horizonY + 31, w, horizonY + 31);

                // Vertical moving perspective lines
                int vpX = w / 2;
                for (int x = -72; x < w + 72; x += 36)
                {
                    int topX = x - offsetX;
                    int bottomX = vpX + (int)((topX - vpX) * 1.45);
                    g.DrawLine(gridPen, topX, horizonY, bottomX, h);
                }
            }

            // 4. Pixel character & scene props (left-center stage)
            int hudWidth = Math.Min(295, Math.Max(220, w / 3));
            int stageRight = w - hudWidth - 18;
            int pxScale = 4; // 16*4 = 64x64 crisp pixel agent
            int bobY = (_state == AgentAnimState.Stopped)
                ? 0
                : (int)Math.Round(Math.Sin(_tick * 0.65) * 3.0);
            int agentX = 38;
            int agentY = horizonY - (16 * pxScale) + 2 + bobY;

            // Ground shadow glow
            using (SolidBrush glowBrush = new SolidBrush(Color.FromArgb(65, accent.R, accent.G, accent.B)))
            {
                g.FillRectangle(glowBrush, agentX + 6, horizonY + 2, 52, 6);
            }

            Dictionary<char, Color> pal = BuildAgentPalette(accent, secondary);
            string[] frame = GetAgentFrame();
            DrawSprite(g, frame, agentX, agentY, pxScale, pal);

            // Scene-specific animated futuristic pixel props
            DrawSceneProps(g, agentX, agentY, horizonY, stageRight, pxScale, accent, secondary, pal);

            // 5. Error glitch scan bars
            if (_state == AgentAnimState.Error && (_tick % 3 == 0))
            {
                using (SolidBrush glitchBrush = new SolidBrush(Color.FromArgb(70, 239, 68, 68)))
                {
                    int gy = (_tick * 29) % Math.Max(20, h - 10);
                    g.FillRectangle(glitchBrush, 0, gy, w, 4);
                }
            }

            // 6. Subtle retro CRT scanlines
            using (SolidBrush scanBrush = new SolidBrush(Color.FromArgb(18, 0, 0, 0)))
            {
                for (int y = 0; y < h; y += 3)
                {
                    g.FillRectangle(scanBrush, 0, y, w, 1);
                }
            }

            // 7. Right-side Futuristic HUD Card
            DrawHudPanel(g, w - hudWidth - 12, 12, hudWidth, h - 24, accent, secondary);

            // 8. Outer neon frame + corner brackets
            using (Pen borderPen = new Pen(Color.FromArgb(140, accent.R, accent.G, accent.B), 1f))
            {
                g.DrawRectangle(borderPen, 0, 0, w - 1, h - 1);
            }
            DrawCornerBrackets(g, w, h, accent);
        }

        private string[] GetAgentFrame()
        {
            bool alt = (_tick / 2) % 2 == 1;
            switch (_state)
            {
                case AgentAnimState.CrawlingStore:
                    return alt ? SpriteRunB : SpriteRunA;
                case AgentAnimState.AnalyzingAi:
                    return alt ? SpriteHoverB : SpriteHoverA;
                case AgentAnimState.GeneratingReport:
                case AgentAnimState.SendingNotify:
                    return alt ? SpriteTypeB : SpriteTypeA;
                case AgentAnimState.Completed:
                    return alt ? SpriteVictoryB : SpriteVictoryA;
                case AgentAnimState.Stopped:
                    return SpriteSleep;
                case AgentAnimState.Error:
                    return alt ? SpriteHoverB : SpriteTypeA;
                default:
                    return alt ? SpriteHoverA : SpriteRunA;
            }
        }

        private void DrawSceneProps(
            Graphics g,
            int agentX,
            int agentY,
            int horizonY,
            int stageRight,
            int pxScale,
            Color accent,
            Color secondary,
            Dictionary<char, Color> pal)
        {
            int sceneStartX = agentX + (16 * pxScale) + 22;
            int sceneWidth = Math.Max(140, stageRight - sceneStartX);

            if (_state == AgentAnimState.Booting)
            {
                // Expanding cyber power ring + boot blocks
                int pulse = (_tick % 6) * 8;
                using (Pen ringPen = new Pen(Color.FromArgb(Math.Max(30, 180 - pulse * 3), accent.R, accent.G, accent.B), 2f))
                {
                    g.DrawRectangle(ringPen, agentX - pulse / 2, agentY - pulse / 2, 64 + pulse, 64 + pulse);
                }
                int bars = 8;
                int activeBars = (_tick % (bars + 1));
                for (int i = 0; i < bars; i++)
                {
                    Color c = (i < activeBars) ? accent : Color.FromArgb(40, 51, 65);
                    using (SolidBrush sb = new SolidBrush(c))
                    {
                        g.FillRectangle(sb, sceneStartX + (i * 18), horizonY - 22, 12, 14);
                    }
                }
                using (Font f = new Font("Consolas", 8.5f, FontStyle.Bold))
                using (SolidBrush tb = new SolidBrush(accent))
                {
                    g.DrawString("INIT CORES... OK", f, tb, sceneStartX, horizonY - 42);
                }
            }
            else if (_state == AgentAnimState.CrawlingStore)
            {
                // Sweeping radar laser beam from visor
                int sweepOffset = (int)(Math.Sin(_tick * 0.45) * 18);
                Point visorOrigin = new Point(agentX + 46, agentY + 26);
                Point[] beamPts = new Point[]
                {
                    visorOrigin,
                    new Point(sceneStartX + sceneWidth - 20, horizonY - 78 + sweepOffset),
                    new Point(sceneStartX + sceneWidth - 20, horizonY - 10 + sweepOffset)
                };
                using (SolidBrush beamBrush = new SolidBrush(Color.FromArgb(38, accent.R, accent.G, accent.B)))
                {
                    g.FillPolygon(beamBrush, beamPts);
                }

                // Moving store cubes (GP green + iOS cyan)
                for (int i = 0; i < 3; i++)
                {
                    int travel = (sceneWidth + 40);
                    int cubeX = sceneStartX + travel - (((_tick * 10) + (i * 115)) % travel);
                    int cubeY = horizonY - 62 + ((i % 2) * 26);
                    Dictionary<char, Color> cubePal = new Dictionary<char, Color>(pal);
                    cubePal['A'] = (i % 2 == 0) ? Color.FromArgb(16, 185, 129) : Color.FromArgb(56, 189, 248);
                    cubePal['V'] = (i % 2 == 0) ? Color.FromArgb(167, 243, 208) : Color.FromArgb(186, 230, 253);
                    DrawSprite(g, PropStoreCube, cubeX, cubeY, 3, cubePal);
                }

                // Tiny flying data packets back to agent
                for (int p = 0; p < 4; p++)
                {
                    int pktX = sceneStartX + sceneWidth - ((_tick * 18 + p * 55) % Math.Max(60, sceneWidth));
                    int pktY = agentY + 20 + ((p % 2) * 12);
                    using (SolidBrush pb = new SolidBrush(secondary))
                    {
                        g.FillRectangle(pb, pktX, pktY, 6, 3);
                    }
                }
            }
            else if (_state == AgentAnimState.AnalyzingAi)
            {
                // Floating holographic AI Neural Core + orbiting nodes
                int coreX = sceneStartX + Math.Min(120, sceneWidth / 3);
                int coreY = agentY + 6 + (int)Math.Round(Math.Cos(_tick * 0.5) * 4.0);
                using (SolidBrush halo = new SolidBrush(Color.FromArgb(55, accent.R, accent.G, accent.B)))
                {
                    g.FillRectangle(halo, coreX - 8, coreY - 8, 56, 44);
                }
                DrawSprite(g, PropBrainCore, coreX, coreY, 4, pal);

                // Neural link beam
                using (Pen linkPen = new Pen(secondary, 2f))
                {
                    int linkY = agentY + 34 + ((_tick % 2 == 0) ? -2 : 2);
                    g.DrawLine(linkPen, agentX + 58, linkY, coreX - 4, coreY + 14);
                }

                // Orbiting pixel neurons
                for (int n = 0; n < 4; n++)
                {
                    double ang = (_tick * 0.45) + (n * Math.PI / 2.0);
                    int nx = coreX + 18 + (int)(Math.Cos(ang) * 34);
                    int ny = coreY + 12 + (int)(Math.Sin(ang) * 20);
                    using (SolidBrush nb = new SolidBrush(n % 2 == 0 ? accent : secondary))
                    {
                        g.FillRectangle(nb, nx, ny, 5, 5);
                    }
                }

                // Live token bars
                int barStartX = coreX + 64;
                if (barStartX + 70 < stageRight)
                {
                    for (int b = 0; b < 5; b++)
                    {
                        int bw = 18 + ((_tick * 7 + b * 19) % 44);
                        using (SolidBrush bb = new SolidBrush(b % 2 == 0 ? accent : secondary))
                        {
                            g.FillRectangle(bb, barStartX, agentY + 10 + b * 10, bw, 5);
                        }
                    }
                }
            }
            else if (_state == AgentAnimState.GeneratingReport)
            {
                // Holo terminal desk + rising pixel bar chart + MD/CSV doc
                int deskX = sceneStartX - 6;
                using (SolidBrush deskBrush = new SolidBrush(Color.FromArgb(30, 41, 59)))
                using (Pen deskPen = new Pen(accent, 1f))
                {
                    g.FillRectangle(deskBrush, deskX, horizonY - 24, 34, 24);
                    g.DrawRectangle(deskPen, deskX, horizonY - 24, 34, 24);
                }

                int docX = sceneStartX + 46;
                DrawSprite(g, PropDoc, docX, horizonY - 46, 4, pal);

                // Animated growing pixel bar chart
                int chartX = docX + 52;
                if (chartX + 90 < stageRight)
                {
                    for (int c = 0; c < 5; c++)
                    {
                        int bh = 10 + ((_tick * 5 + c * 11) % 36);
                        Color barCol = (c % 2 == 0) ? accent : secondary;
                        using (SolidBrush bb = new SolidBrush(barCol))
                        {
                            g.FillRectangle(bb, chartX + c * 16, horizonY - bh - 4, 10, bh);
                        }
                    }
                }
            }
            else if (_state == AgentAnimState.SendingNotify)
            {
                // Floating pixel satellite on right + ascending signal waves & packets
                int satX = Math.Min(stageRight - 58, sceneStartX + sceneWidth - 62);
                int satY = 18 + (int)Math.Round(Math.Sin(_tick * 0.4) * 3.0);
                DrawSprite(g, PropSatellite, satX, satY, 4, pal);

                Point emit = new Point(agentX + 60, agentY + 30);
                Point recv = new Point(satX + 18, satY + 26);

                using (Pen beamPen = new Pen(Color.FromArgb(90, accent.R, accent.G, accent.B), 2f))
                {
                    beamPen.DashStyle = DashStyle.Dot;
                    g.DrawLine(beamPen, emit, recv);
                }

                // Moving glowing packet squares along uplink path
                for (int p = 0; p < 3; p++)
                {
                    float t = ((_tick * 0.12f) + (p * 0.33f)) % 1.0f;
                    int px = (int)(emit.X + (recv.X - emit.X) * t);
                    int py = (int)(emit.Y + (recv.Y - emit.Y) * t);
                    using (SolidBrush pb = new SolidBrush(p % 2 == 0 ? accent : secondary))
                    {
                        g.FillRectangle(pb, px - 4, py - 4, 8, 8);
                    }
                }

                using (Font f = new Font("Consolas", 8f, FontStyle.Bold))
                using (SolidBrush tb = new SolidBrush(secondary))
                {
                    g.DrawString("TX >> SHEETS + TG", f, tb, sceneStartX, horizonY - 22);
                }
            }
            else if (_state == AgentAnimState.Completed)
            {
                // Celebratory neon pixel confetti bursts
                for (int i = 0; i < 12; i++)
                {
                    int cx = sceneStartX + ((i * 29 + _tick * 3) % Math.Max(80, sceneWidth - 20));
                    int cy = 12 + ((i * 17 + _tick * 6) % Math.Max(40, horizonY - 20));
                    Color col = (i % 3 == 0) ? accent : (i % 3 == 1 ? secondary : Color.FromArgb(248, 250, 252));
                    using (SolidBrush cb = new SolidBrush(col))
                    {
                        g.FillRectangle(cb, cx, cy, 4, 4);
                    }
                }
                using (Font f = new Font("Consolas", 11f, FontStyle.Bold))
                using (SolidBrush tb = new SolidBrush(accent))
                {
                    g.DrawString("[ 100% SYNCED ]", f, tb, sceneStartX + 10, agentY + 22);
                }
            }
            else if (_state == AgentAnimState.Stopped)
            {
                // Floating pixel Zzz
                int drift = (_tick % 8) * 3;
                using (Font f = new Font("Consolas", 10f, FontStyle.Bold))
                using (SolidBrush zb = new SolidBrush(accent))
                {
                    g.DrawString("z", f, zb, agentX + 66, agentY + 8 - drift / 2);
                    g.DrawString("Z", f, zb, agentX + 82, agentY - 2 - drift);
                }
                using (Font f2 = new Font("Consolas", 8.5f, FontStyle.Bold))
                using (SolidBrush mb = new SolidBrush(Color.FromArgb(148, 163, 184)))
                {
                    g.DrawString("AGENT PAUSED // READY", f2, mb, sceneStartX + 18, horizonY - 34);
                }
            }
            else if (_state == AgentAnimState.Error)
            {
                // Flashing alert pixel badge
                bool flash = (_tick % 2 == 0);
                using (SolidBrush ab = new SolidBrush(flash ? accent : secondary))
                {
                    g.FillRectangle(ab, sceneStartX + 16, agentY + 12, 26, 26);
                }
                using (Font f = new Font("Consolas", 14f, FontStyle.Bold))
                using (SolidBrush eb = new SolidBrush(Color.FromArgb(15, 23, 42)))
                {
                    g.DrawString("!", f, eb, sceneStartX + 21, agentY + 12);
                }
                using (Font f2 = new Font("Consolas", 9f, FontStyle.Bold))
                using (SolidBrush tb = new SolidBrush(accent))
                {
                    g.DrawString("CHECK LOG OUTPUT", f2, tb, sceneStartX + 52, agentY + 19);
                }
            }
        }

        private void DrawHudPanel(Graphics g, int x, int y, int w, int h, Color accent, Color secondary)
        {
            using (SolidBrush hudBg = new SolidBrush(Color.FromArgb(205, 11, 18, 38)))
            using (Pen hudBorder = new Pen(Color.FromArgb(120, accent.R, accent.G, accent.B), 1f))
            {
                g.FillRectangle(hudBg, x, y, w, h);
                g.DrawRectangle(hudBorder, x, y, w, h);
            }

            // Active status dot
            bool dotOn = (_state == AgentAnimState.Stopped) ? false : (_tick % 3 != 0);
            using (SolidBrush dotBrush = new SolidBrush(dotOn ? accent : Color.FromArgb(71, 85, 105)))
            {
                g.FillRectangle(dotBrush, x + 12, y + 13, 8, 8);
            }

            using (Font codeFont = new Font("Consolas", 9f, FontStyle.Bold))
            using (SolidBrush codeBrush = new SolidBrush(accent))
            {
                g.DrawString(GetStateCode(), codeFont, codeBrush, x + 26, y + 9);
            }

            using (Font titleFont = new Font("Segoe UI", 9.2f, FontStyle.Bold))
            using (SolidBrush titleBrush = new SolidBrush(Color.FromArgb(248, 250, 252)))
            {
                RectangleF textRect = new RectangleF(x + 12, y + 32, w - 24, 38);
                g.DrawString(_actionTitle, titleFont, titleBrush, textRect);
            }

            // Sub badge pill
            using (SolidBrush badgeBg = new SolidBrush(Color.FromArgb(45, accent.R, accent.G, accent.B)))
            using (Font badgeFont = new Font("Consolas", 8f, FontStyle.Bold))
            using (SolidBrush badgeText = new SolidBrush(secondary))
            {
                g.FillRectangle(badgeBg, x + 12, y + h - 28, Math.Max(80, w - 92), 18);
                g.DrawString(_subBadge, badgeFont, badgeText, x + 18, y + h - 26);
            }

            // Animated 5-bar neon activity meter
            int eqX = x + w - 68;
            int eqBaseY = y + h - 10;
            for (int i = 0; i < 5; i++)
            {
                int barH = (_state == AgentAnimState.Stopped)
                    ? 3
                    : (_state == AgentAnimState.Completed)
                        ? 14
                        : 4 + ((_tick * 3 + i * 7) % 14);
                using (SolidBrush eqBrush = new SolidBrush(i % 2 == 0 ? accent : secondary))
                {
                    g.FillRectangle(eqBrush, eqX + i * 11, eqBaseY - barH, 7, barH);
                }
            }
        }

        private static void DrawSprite(
            Graphics g,
            string[] rows,
            int ox,
            int oy,
            int scale,
            Dictionary<char, Color> palette)
        {
            for (int r = 0; r < rows.Length; r++)
            {
                string row = rows[r];
                for (int c = 0; c < row.Length; c++)
                {
                    char ch = row[c];
                    if (ch == '.' || ch == ' ') continue;
                    Color col;
                    if (palette.TryGetValue(ch, out col))
                    {
                        using (SolidBrush b = new SolidBrush(col))
                        {
                            g.FillRectangle(b, ox + c * scale, oy + r * scale, scale, scale);
                        }
                    }
                }
            }
        }

        private static void DrawCornerBrackets(Graphics g, int w, int h, Color accent)
        {
            using (Pen p = new Pen(accent, 2f))
            {
                int len = 10;
                // Top-left
                g.DrawLine(p, 1, 1, len, 1);
                g.DrawLine(p, 1, 1, 1, len);
                // Top-right
                g.DrawLine(p, w - len - 1, 1, w - 2, 1);
                g.DrawLine(p, w - 2, 1, w - 2, len);
                // Bottom-left
                g.DrawLine(p, 1, h - 2, len, h - 2);
                g.DrawLine(p, 1, h - len - 1, 1, h - 2);
                // Bottom-right
                g.DrawLine(p, w - len - 1, h - 2, w - 2, h - 2);
                g.DrawLine(p, w - 2, h - len - 1, w - 2, h - 2);
            }
        }
    }

    internal sealed class ModernProgressBar : Control
    {
        private int _value;
        private Color _barColor = Color.FromArgb(56, 189, 248);

        public ModernProgressBar()
        {
            SetStyle(
                ControlStyles.UserPaint |
                ControlStyles.AllPaintingInWmPaint |
                ControlStyles.OptimizedDoubleBuffer |
                ControlStyles.ResizeRedraw,
                true
            );
            Height = 26;
        }

        public int Value
        {
            get { return _value; }
            set
            {
                int clamped = Math.Max(0, Math.Min(100, value));
                if (_value != clamped)
                {
                    _value = clamped;
                    Invalidate();
                }
            }
        }

        public Color BarColor
        {
            get { return _barColor; }
            set
            {
                if (_barColor != value)
                {
                    _barColor = value;
                    Invalidate();
                }
            }
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            e.Graphics.SmoothingMode = SmoothingMode.AntiAlias;
            Rectangle rect = new Rectangle(0, 0, Width - 1, Height - 1);

            using (GraphicsPath bgPath = CreateRoundedRect(rect, 8))
            using (SolidBrush bgBrush = new SolidBrush(Color.FromArgb(30, 41, 59)))
            using (Pen borderPen = new Pen(Color.FromArgb(51, 65, 85), 1f))
            {
                e.Graphics.FillPath(bgBrush, bgPath);
                e.Graphics.DrawPath(borderPen, bgPath);
            }

            if (_value > 0)
            {
                int fillWidth = (int)Math.Round((Width - 2) * (_value / 100.0));
                if (fillWidth > 6)
                {
                    Rectangle fillRect = new Rectangle(1, 1, fillWidth, Height - 3);
                    using (GraphicsPath fillPath = CreateRoundedRect(fillRect, 7))
                    using (SolidBrush fillBrush = new SolidBrush(_barColor))
                    {
                        e.Graphics.FillPath(fillBrush, fillPath);
                    }
                }
            }

            string pctText = string.Format("{0}%", _value);
            using (Font pctFont = new Font("Segoe UI", 9.5f, FontStyle.Bold))
            using (StringFormat sf = new StringFormat())
            {
                sf.Alignment = StringAlignment.Center;
                sf.LineAlignment = StringAlignment.Center;
                using (SolidBrush textBrush = new SolidBrush(Color.FromArgb(248, 250, 252)))
                {
                    e.Graphics.DrawString(pctText, pctFont, textBrush, ClientRectangle, sf);
                }
            }
        }

        private static GraphicsPath CreateRoundedRect(Rectangle bounds, int radius)
        {
            int d = radius * 2;
            GraphicsPath path = new GraphicsPath();
            path.AddArc(bounds.X, bounds.Y, d, d, 180, 90);
            path.AddArc(bounds.Right - d, bounds.Y, d, d, 270, 90);
            path.AddArc(bounds.Right - d, bounds.Bottom - d, d, d, 0, 90);
            path.AddArc(bounds.X, bounds.Bottom - d, d, d, 90, 90);
            path.CloseFigure();
            return path;
        }
    }

    public sealed class MainForm : Form
    {
        private static readonly string DefaultProjectDir = @"e:\Idea Research\puzzle-market-agent";

        private static readonly Color BgWindow = Color.FromArgb(15, 23, 42);
        private static readonly Color BgCard = Color.FromArgb(30, 41, 59);
        private static readonly Color BgLog = Color.FromArgb(9, 14, 26);
        private static readonly Color BorderColor = Color.FromArgb(51, 65, 85);
        private static readonly Color TextPrimary = Color.FromArgb(248, 250, 252);
        private static readonly Color TextMuted = Color.FromArgb(148, 163, 184);
        private static readonly Color AccentBlue = Color.FromArgb(56, 189, 248);
        private static readonly Color AccentGreen = Color.FromArgb(16, 185, 129);
        private static readonly Color AccentAmber = Color.FromArgb(245, 158, 11);
        private static readonly Color AccentRed = Color.FromArgb(239, 68, 68);

        private readonly string _projectDir;
        private readonly bool _demoMode;
        private readonly CyberPixelStage _pixelStage;
        private readonly Label _lblStatus;
        private readonly Label _lblStepDetail;
        private readonly Label _lblTimer;
        private readonly ModernProgressBar _progressBar;
        private readonly Label[] _stepPills = new Label[4];
        private readonly ComboBox _cmbMarkets;
        private readonly RichTextBox _txtLog;
        private readonly Button _btnOpenMd;
        private readonly Button _btnOpenCsv;
        private readonly Button _btnOpenFolder;
        private readonly Button _btnStop;
        private readonly Button _btnRerun;
        private readonly Timer _elapsedTimer;
        private readonly Timer _demoTimer;
        private int _demoIndex;

        private Process _activeProcess;
        private DateTime _runStartedAt;
        private bool _isRunning;
        private bool _userStopped;
        private string _latestMdPath;
        private string _latestCsvPath;
        private int _currentCountryIndex;
        private int _totalCountries = 3;

        public MainForm(string projectDir, bool demoMode)
        {
            _projectDir = projectDir;
            _demoMode = demoMode;

            Text = demoMode
                ? "Puzzle Market Agent — Cyber Pixel Animation Demo"
                : "Puzzle Market Agent — Daily Research";
            Size = new Size(940, 770);
            MinimumSize = new Size(780, 640);
            StartPosition = FormStartPosition.CenterScreen;
            BackColor = BgWindow;
            ForeColor = TextPrimary;
            Font = new Font("Segoe UI", 9.5f);
            try
            {
                Icon associated = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
                if (associated != null) Icon = associated;
            }
            catch
            {
                // Ignore if icon cannot be extracted
            }

            // Header panel
            Panel headerPanel = new Panel();
            headerPanel.Dock = DockStyle.Top;
            headerPanel.Height = 68;
            headerPanel.Padding = new Padding(20, 12, 20, 8);
            headerPanel.BackColor = BgWindow;

            Label lblTitle = new Label();
            lblTitle.Text = "PUZZLE MARKET AGENT";
            lblTitle.Font = new Font("Segoe UI", 14f, FontStyle.Bold);
            lblTitle.ForeColor = TextPrimary;
            lblTitle.Location = new Point(20, 10);
            lblTitle.AutoSize = true;

            Label lblSubtitle = new Label();
            lblSubtitle.Text = string.Format("Thư mục: {0}", _projectDir);
            lblSubtitle.Font = new Font("Segoe UI", 8.5f);
            lblSubtitle.ForeColor = TextMuted;
            lblSubtitle.Location = new Point(22, 38);
            lblSubtitle.AutoSize = true;

            Label lblMkt = new Label();
            lblMkt.Text = "Thị trường:";
            lblMkt.ForeColor = TextMuted;
            lblMkt.AutoSize = true;
            lblMkt.Anchor = AnchorStyles.Top | AnchorStyles.Right;
            lblMkt.Location = new Point(588, 22);

            _cmbMarkets = new ComboBox();
            _cmbMarkets.DropDownStyle = ComboBoxStyle.DropDownList;
            _cmbMarkets.BackColor = BgCard;
            _cmbMarkets.ForeColor = TextPrimary;
            _cmbMarkets.FlatStyle = FlatStyle.Flat;
            _cmbMarkets.Width = 225;
            _cmbMarkets.Anchor = AnchorStyles.Top | AnchorStyles.Right;
            _cmbMarkets.Location = new Point(668, 18);
            _cmbMarkets.Items.Add("Mặc định (us,vn,gb)");
            _cmbMarkets.Items.Add("Chỉ US (us)");
            _cmbMarkets.Items.Add("US + VN (us,vn)");
            _cmbMarkets.SelectedIndex = 0;

            headerPanel.Controls.Add(lblTitle);
            headerPanel.Controls.Add(lblSubtitle);
            headerPanel.Controls.Add(lblMkt);
            headerPanel.Controls.Add(_cmbMarkets);

            // Futuristic pixel character animation stage
            Panel stageWrapper = new Panel();
            stageWrapper.Dock = DockStyle.Top;
            stageWrapper.Height = 148;
            stageWrapper.Padding = new Padding(20, 2, 20, 10);
            stageWrapper.BackColor = BgWindow;

            _pixelStage = new CyberPixelStage();
            _pixelStage.Dock = DockStyle.Fill;
            stageWrapper.Controls.Add(_pixelStage);

            // Progress card
            Panel progressCard = new Panel();
            progressCard.Dock = DockStyle.Top;
            progressCard.Height = 148;
            progressCard.Padding = new Padding(20, 4, 20, 12);
            progressCard.BackColor = BgWindow;

            Panel cardInner = new Panel();
            cardInner.Dock = DockStyle.Fill;
            cardInner.BackColor = BgCard;
            cardInner.Padding = new Padding(16, 12, 16, 12);
            progressCard.Controls.Add(cardInner);

            _lblStatus = new Label();
            _lblStatus.Text = "Đang khởi động quy trình Daily Market Research...";
            _lblStatus.Font = new Font("Segoe UI", 10.5f, FontStyle.Bold);
            _lblStatus.ForeColor = AccentBlue;
            _lblStatus.Location = new Point(16, 12);
            _lblStatus.AutoSize = true;

            _lblTimer = new Label();
            _lblTimer.Text = "00:00";
            _lblTimer.Font = new Font("Consolas", 11f, FontStyle.Bold);
            _lblTimer.ForeColor = TextPrimary;
            _lblTimer.Anchor = AnchorStyles.Top | AnchorStyles.Right;
            _lblTimer.Location = new Point(cardInner.Width - 78, 12);
            _lblTimer.AutoSize = true;

            _lblStepDetail = new Label();
            _lblStepDetail.Text = "Chuẩn bị chạy: collect -> analyze-ai -> report -> notify";
            _lblStepDetail.Font = new Font("Segoe UI", 8.8f);
            _lblStepDetail.ForeColor = TextMuted;
            _lblStepDetail.Location = new Point(16, 36);
            _lblStepDetail.AutoSize = true;

            _progressBar = new ModernProgressBar();
            _progressBar.Location = new Point(16, 60);
            _progressBar.Width = cardInner.Width - 32;
            _progressBar.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
            _progressBar.Value = 2;

            string[] stepTitles = new string[]
            {
                "1. Thu thập Store",
                "2. Phân tích AI",
                "3. Xuất Báo Cáo",
                "4. Gửi Thông Báo"
            };

            FlowLayoutPanel pillsRow = new FlowLayoutPanel();
            pillsRow.Location = new Point(14, 94);
            pillsRow.Size = new Size(cardInner.Width - 28, 30);
            pillsRow.Anchor = AnchorStyles.Top | AnchorStyles.Left | AnchorStyles.Right;
            pillsRow.WrapContents = false;
            pillsRow.BackColor = Color.Transparent;

            for (int i = 0; i < stepTitles.Length; i++)
            {
                Label pill = new Label();
                pill.Text = stepTitles[i];
                pill.Font = new Font("Segoe UI", 8.5f, FontStyle.Bold);
                pill.ForeColor = TextMuted;
                pill.BackColor = Color.FromArgb(15, 23, 42);
                pill.TextAlign = ContentAlignment.MiddleCenter;
                pill.Size = new Size(192, 26);
                pill.Margin = new Padding(0, 0, 8, 0);
                _stepPills[i] = pill;
                pillsRow.Controls.Add(pill);
            }

            cardInner.Controls.Add(_lblStatus);
            cardInner.Controls.Add(_lblTimer);
            cardInner.Controls.Add(_lblStepDetail);
            cardInner.Controls.Add(_progressBar);
            cardInner.Controls.Add(pillsRow);

            // Footer action buttons
            Panel footerPanel = new Panel();
            footerPanel.Dock = DockStyle.Bottom;
            footerPanel.Height = 60;
            footerPanel.Padding = new Padding(20, 10, 20, 12);
            footerPanel.BackColor = BgWindow;

            _btnOpenMd = CreateActionButton("Mở báo cáo (.md)", Color.FromArgb(30, 64, 175), 145);
            _btnOpenMd.Location = new Point(20, 12);
            _btnOpenMd.Enabled = false;
            _btnOpenMd.Click += delegate { OpenFileSafe(_latestMdPath); };

            _btnOpenCsv = CreateActionButton("Mở Excel (.csv)", Color.FromArgb(6, 95, 70), 138);
            _btnOpenCsv.Location = new Point(173, 12);
            _btnOpenCsv.Enabled = false;
            _btnOpenCsv.Click += delegate { OpenFileSafe(_latestCsvPath); };

            _btnOpenFolder = CreateActionButton("Thư mục reports", BgCard, 138);
            _btnOpenFolder.Location = new Point(319, 12);
            _btnOpenFolder.Click += delegate
            {
                string reportsDir = Path.Combine(_projectDir, "reports");
                if (Directory.Exists(reportsDir))
                {
                    Process.Start("explorer.exe", reportsDir);
                }
            };

            _btnStop = CreateActionButton("Dừng", Color.FromArgb(153, 27, 27), 90);
            _btnStop.Anchor = AnchorStyles.Top | AnchorStyles.Right;
            _btnStop.Location = new Point(686, 12);
            _btnStop.Click += delegate { StopActiveProcess(); };

            _btnRerun = CreateActionButton("Chạy lại", Color.FromArgb(2, 132, 199), 110);
            _btnRerun.Anchor = AnchorStyles.Top | AnchorStyles.Right;
            _btnRerun.Location = new Point(784, 12);
            _btnRerun.Enabled = false;
            _btnRerun.Click += delegate { StartDailyPipeline(); };

            footerPanel.Controls.Add(_btnOpenMd);
            footerPanel.Controls.Add(_btnOpenCsv);
            footerPanel.Controls.Add(_btnOpenFolder);
            footerPanel.Controls.Add(_btnStop);
            footerPanel.Controls.Add(_btnRerun);

            // Log console panel
            Panel logContainer = new Panel();
            logContainer.Dock = DockStyle.Fill;
            logContainer.Padding = new Padding(20, 0, 20, 4);
            logContainer.BackColor = BgWindow;

            _txtLog = new RichTextBox();
            _txtLog.Dock = DockStyle.Fill;
            _txtLog.BackColor = BgLog;
            _txtLog.ForeColor = Color.FromArgb(226, 232, 240);
            _txtLog.Font = new Font("Consolas", 9.2f);
            _txtLog.BorderStyle = BorderStyle.FixedSingle;
            _txtLog.ReadOnly = true;
            _txtLog.WordWrap = true;
            _txtLog.DetectUrls = false;
            logContainer.Controls.Add(_txtLog);

            Controls.Add(logContainer);
            Controls.Add(progressCard);
            Controls.Add(stageWrapper);
            Controls.Add(headerPanel);
            Controls.Add(footerPanel);

            _elapsedTimer = new Timer();
            _elapsedTimer.Interval = 500;
            _elapsedTimer.Tick += delegate
            {
                if (_isRunning)
                {
                    TimeSpan span = DateTime.Now - _runStartedAt;
                    _lblTimer.Text = string.Format("{0:00}:{1:00}", (int)span.TotalMinutes, span.Seconds);
                }
            };

            _demoTimer = new Timer();
            _demoTimer.Interval = 2500;
            _demoTimer.Tick += delegate
            {
                AdvanceDemoState();
            };

            Shown += delegate
            {
                if (_demoMode)
                {
                    _btnStop.Enabled = false;
                    _btnRerun.Enabled = true;
                    _btnRerun.Text = "Chạy thật";
                    AppendLog("[Demo] Đang trình diễn toàn bộ animation nhân vật futuristic pixel (2.5s/trạng thái).\n", AccentBlue);
                    AdvanceDemoState();
                    _demoTimer.Start();
                }
                else
                {
                    StartDailyPipeline();
                }
            };
            FormClosing += delegate
            {
                _demoTimer.Stop();
                _demoTimer.Dispose();
                StopActiveProcess();
            };
        }

        private void AdvanceDemoState()
        {
            AgentAnimState[] states = new AgentAnimState[]
            {
                AgentAnimState.Booting,
                AgentAnimState.CrawlingStore,
                AgentAnimState.AnalyzingAi,
                AgentAnimState.GeneratingReport,
                AgentAnimState.SendingNotify,
                AgentAnimState.Completed,
                AgentAnimState.Stopped,
                AgentAnimState.Error
            };
            string[] titles = new string[]
            {
                "Đang khởi động lõi AI Agent...",
                "Đang cào Google Play & App Store (US 1/3)...",
                "AI Gemini đang phân loại sub-genre & review...",
                "Đang xuất báo cáo Markdown & CSV...",
                "Đang đẩy dữ liệu lên Sheets & Telegram...",
                "Hoàn tất Daily Market Research (100%)!",
                "Đã dừng bởi người dùng.",
                "Phát hiện lỗi — kiểm tra log output."
            };
            string[] badges = new string[]
            {
                "SYSTEM BOOT",
                "GOOGLE PLAY • US",
                "GEMINI AI • 4/12",
                "BUILD MD + CSV",
                "SHEETS + TELEGRAM",
                "100% SYNCED",
                "STANDBY MODE",
                "EXIT CODE 1"
            };
            int[] progress = new int[] { 5, 38, 72, 88, 96, 100, 42, 65 };

            int i = _demoIndex % states.Length;
            _pixelStage.SetState(states[i], titles[i], badges[i]);
            _lblStatus.Text = titles[i];
            _lblStepDetail.Text = string.Format("[DEMO {0}/{1}] {2}", i + 1, states.Length, badges[i]);
            _progressBar.Value = progress[i];
            if (i == 5) { _progressBar.BarColor = AccentGreen; SetActiveStep(4); }
            else if (i == 6) { _progressBar.BarColor = AccentAmber; }
            else if (i == 7) { _progressBar.BarColor = AccentRed; }
            else { _progressBar.BarColor = AccentBlue; SetActiveStep(Math.Min(3, Math.Max(0, i - 1))); }
            _demoIndex++;
        }

        private static Button CreateActionButton(string text, Color backColor, int width)
        {
            Button btn = new Button();
            btn.Text = text;
            btn.Width = width;
            btn.Height = 36;
            btn.FlatStyle = FlatStyle.Flat;
            btn.FlatAppearance.BorderColor = BorderColor;
            btn.FlatAppearance.BorderSize = 1;
            btn.BackColor = backColor;
            btn.ForeColor = TextPrimary;
            btn.Font = new Font("Segoe UI", 9f, FontStyle.Bold);
            btn.Cursor = Cursors.Hand;
            return btn;
        }

        private string GetSelectedCountriesArg()
        {
            if (_cmbMarkets.SelectedIndex == 1)
            {
                _totalCountries = 1;
                return "--countries=us";
            }
            if (_cmbMarkets.SelectedIndex == 2)
            {
                _totalCountries = 2;
                return "--countries=us,vn";
            }
            _totalCountries = 3;
            return "--countries=us,vn,gb";
        }

        private void ResetStepPills()
        {
            for (int i = 0; i < _stepPills.Length; i++)
            {
                _stepPills[i].BackColor = BgWindow;
                _stepPills[i].ForeColor = TextMuted;
            }
        }

        private void SetActiveStep(int activeIndex)
        {
            for (int i = 0; i < _stepPills.Length; i++)
            {
                if (i < activeIndex)
                {
                    _stepPills[i].BackColor = Color.FromArgb(6, 78, 59);
                    _stepPills[i].ForeColor = Color.FromArgb(167, 243, 208);
                }
                else if (i == activeIndex)
                {
                    _stepPills[i].BackColor = Color.FromArgb(7, 89, 133);
                    _stepPills[i].ForeColor = Color.FromArgb(186, 230, 253);
                }
                else
                {
                    _stepPills[i].BackColor = BgWindow;
                    _stepPills[i].ForeColor = TextMuted;
                }
            }
        }

        private void StartDailyPipeline()
        {
            if (_isRunning) return;
            _demoTimer.Stop();
            _btnRerun.Text = "Chạy lại";

            if (!Directory.Exists(_projectDir) || !File.Exists(Path.Combine(_projectDir, "package.json")))
            {
                MessageBox.Show(
                    string.Format("Không tìm thấy dự án tại:\n{0}", _projectDir),
                    "Lỗi thư mục dự án",
                    MessageBoxButtons.OK,
                    MessageBoxIcon.Error
                );
                return;
            }

            _isRunning = true;
            _userStopped = false;
            _runStartedAt = DateTime.Now;
            _currentCountryIndex = 0;
            _latestMdPath = null;
            _latestCsvPath = null;

            string countriesArg = GetSelectedCountriesArg();

            _txtLog.Clear();
            ResetStepPills();
            SetActiveStep(0);
            _progressBar.BarColor = AccentBlue;
            _progressBar.Value = 4;
            _lblStatus.ForeColor = AccentBlue;
            _lblStatus.Text = "Đang chạy Daily Market Research...";
            _lblStepDetail.Text = string.Format("Khởi chạy: npm run daily -- {0}", countriesArg);
            _lblTimer.Text = "00:00";
            _pixelStage.SetState(AgentAnimState.Booting, "Đang khởi động quy trình Daily Research...", countriesArg.Replace("--countries=", "MARKETS: ").ToUpper());

            _cmbMarkets.Enabled = false;
            _btnRerun.Enabled = false;
            _btnStop.Enabled = true;
            _btnOpenMd.Enabled = false;
            _btnOpenCsv.Enabled = false;
            _elapsedTimer.Start();

            AppendLog(string.Format("[Launcher] Working Directory: {0}\n", _projectDir), AccentBlue);
            AppendLog(string.Format("[Launcher] Command: npm run daily -- {0}\n\n", countriesArg), AccentBlue);

            ProcessStartInfo psi = new ProcessStartInfo();
            psi.FileName = "cmd.exe";
            psi.Arguments = string.Format("/c chcp 65001>nul && npm run daily -- {0}", countriesArg);
            psi.WorkingDirectory = _projectDir;
            psi.UseShellExecute = false;
            psi.CreateNoWindow = true;
            psi.RedirectStandardOutput = true;
            psi.RedirectStandardError = true;
            psi.StandardOutputEncoding = Encoding.UTF8;
            psi.StandardErrorEncoding = Encoding.UTF8;

            _activeProcess = new Process();
            _activeProcess.StartInfo = psi;
            _activeProcess.EnableRaisingEvents = true;

            _activeProcess.OutputDataReceived += delegate(object sender, DataReceivedEventArgs args)
            {
                if (args.Data != null)
                {
                    HandleOutputLine(args.Data, false);
                }
            };
            _activeProcess.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs args)
            {
                if (args.Data != null)
                {
                    HandleOutputLine(args.Data, true);
                }
            };
            _activeProcess.Exited += delegate
            {
                int exitCode = 0;
                try { exitCode = _activeProcess.ExitCode; } catch { }
                OnPipelineExited(exitCode);
            };

            try
            {
                _activeProcess.Start();
                _activeProcess.BeginOutputReadLine();
                _activeProcess.BeginErrorReadLine();
            }
            catch (Exception ex)
            {
                AppendLog(string.Format("[Launcher] Lỗi khởi chạy tiến trình: {0}\n", ex.Message), AccentRed);
                OnPipelineExited(1);
            }
        }

        private void HandleOutputLine(string line, bool isStderr)
        {
            if (IsDisposed) return;

            BeginInvoke((MethodInvoker)delegate
            {
                Color lineColor = Color.FromArgb(226, 232, 240);
                if (isStderr || line.Contains("[Error]") || line.Contains("Fatal error"))
                {
                    lineColor = line.Contains("Bỏ qua") || line.Contains("Warning") ? AccentAmber : AccentRed;
                }
                else if (line.Contains("Done (") || line.Contains("Sent ") || line.Contains("Uploaded rows"))
                {
                    lineColor = AccentGreen;
                }
                else if (line.StartsWith("[Collect]") || line.StartsWith("[Google Play]") || line.StartsWith("[App Store]") || line.StartsWith("[AI]"))
                {
                    lineColor = AccentBlue;
                }

                AppendLog(line + "\n", lineColor);
                UpdateProgressFromLog(line);
            });
        }

        private void UpdateProgressFromLog(string line)
        {
            int slicePerCountry = Math.Max(15, 58 / Math.Max(1, _totalCountries));

            if (line.Contains("[Google Play] Crawling market="))
            {
                _currentCountryIndex++;
                SetActiveStep(0);
                int pct = Math.Min(58, 6 + ((_currentCountryIndex - 1) * slicePerCountry));
                _progressBar.Value = Math.Max(_progressBar.Value, pct);
                string marketTag = ExtractMarketTag(line);
                string detail = string.Format("Bước 1/4: Đang cào Google Play ({0}/{1})...", _currentCountryIndex, _totalCountries);
                _lblStepDetail.Text = detail;
                _pixelStage.SetState(AgentAnimState.CrawlingStore, detail, "GOOGLE PLAY • " + marketTag);
            }
            else if (line.Contains("[Google Play] Done"))
            {
                int pct = Math.Min(60, 6 + ((_currentCountryIndex - 1) * slicePerCountry) + (slicePerCountry / 2));
                _progressBar.Value = Math.Max(_progressBar.Value, pct);
            }
            else if (line.Contains("[App Store] Crawling market="))
            {
                SetActiveStep(0);
                string marketTag = ExtractMarketTag(line);
                string detail = string.Format("Bước 1/4: Đang cào App Store ({0}/{1})...", _currentCountryIndex, _totalCountries);
                _lblStepDetail.Text = detail;
                _pixelStage.SetState(AgentAnimState.CrawlingStore, detail, "APP STORE • " + marketTag);
            }
            else if (line.Contains("[App Store] Done"))
            {
                int pct = Math.Min(62, 6 + (_currentCountryIndex * slicePerCountry));
                _progressBar.Value = Math.Max(_progressBar.Value, pct);
            }
            else if (line.Contains("[ReleaseEnricher]"))
            {
                SetActiveStep(0);
                string detail = "Bước 1/4: Đang kiểm tra ngày phát hành soft-launch...";
                _lblStepDetail.Text = detail;
                _pixelStage.SetState(AgentAnimState.CrawlingStore, detail, "VERIFY RELEASE DATES");
            }
            else if (line.Contains("[AI] Running Sub-genre"))
            {
                SetActiveStep(1);
                _progressBar.Value = Math.Max(_progressBar.Value, 65);
                string detail = "Bước 2/4: AI Gemini đang phân loại sub-genre & phân tích review...";
                _lblStepDetail.Text = detail;
                _pixelStage.SetState(AgentAnimState.AnalyzingAi, detail, "GEMINI AI • ACTIVE");
            }
            else if (line.Contains("[AI][Analyzed]") || line.Contains("[AI][Cache Hit]"))
            {
                SetActiveStep(1);
                Match m = Regex.Match(line, @"\[(\d+)/(\d+)\]");
                if (m.Success)
                {
                    int cur = int.Parse(m.Groups[1].Value);
                    int tot = Math.Max(1, int.Parse(m.Groups[2].Value));
                    int pct = 65 + (int)Math.Round((cur / (double)tot) * 18.0);
                    _progressBar.Value = Math.Max(_progressBar.Value, Math.Min(83, pct));
                    string detail = string.Format("Bước 2/4: Phân tích AI ({0}/{1})...", cur, tot);
                    _lblStepDetail.Text = detail;
                    _pixelStage.SetState(AgentAnimState.AnalyzingAi, detail, string.Format("GEMINI AI • {0}/{1}", cur, tot));
                }
            }
            else if (line.Contains("[AI] Summary:") || line.Contains("[AI] Bỏ qua"))
            {
                SetActiveStep(2);
                _progressBar.Value = Math.Max(_progressBar.Value, 85);
                string detail = "Bước 3/4: Đang tổng hợp chỉ số & xuất báo cáo Markdown/CSV...";
                _lblStepDetail.Text = detail;
                _pixelStage.SetState(AgentAnimState.GeneratingReport, detail, "BUILD MD + CSV");
            }
            else if (line.Contains("PUZZLE MARKET AGENT REPORT"))
            {
                SetActiveStep(2);
                _progressBar.Value = Math.Max(_progressBar.Value, 90);
                _pixelStage.SetState(AgentAnimState.GeneratingReport, "Đang tổng hợp bảng Breakout & Signal Tier...", "BUILD MD + CSV");
            }
            else if (line.Contains("- Markdown:"))
            {
                int idx = line.IndexOf("- Markdown:", StringComparison.Ordinal);
                if (idx >= 0)
                {
                    _latestMdPath = line.Substring(idx + "- Markdown:".Length).Trim();
                    _btnOpenMd.Enabled = File.Exists(_latestMdPath);
                }
            }
            else if (line.Contains("- CSV:"))
            {
                int idx = line.IndexOf("- CSV:", StringComparison.Ordinal);
                if (idx >= 0)
                {
                    _latestCsvPath = line.Substring(idx + "- CSV:".Length).Trim();
                    _btnOpenCsv.Enabled = File.Exists(_latestCsvPath);
                    SetActiveStep(3);
                    _progressBar.Value = Math.Max(_progressBar.Value, 94);
                    string detail = "Bước 4/4: Đang gửi báo cáo qua Telegram & Google Sheets...";
                    _lblStepDetail.Text = detail;
                    _pixelStage.SetState(AgentAnimState.SendingNotify, detail, "SHEETS + TELEGRAM");
                }
            }
            else if (line.Contains("[Telegram]") || line.Contains("[GoogleSheets]"))
            {
                SetActiveStep(3);
                _progressBar.Value = Math.Max(_progressBar.Value, 97);
                _pixelStage.SetState(AgentAnimState.SendingNotify, "Đang đồng bộ báo cáo lên Cloud...", "SHEETS + TELEGRAM");
            }
        }

        private static string ExtractMarketTag(string line)
        {
            Match m = Regex.Match(line, @"market=([A-Za-z]+)");
            if (m.Success) return m.Groups[1].Value.ToUpper();
            return "GLOBAL";
        }

        private void OnPipelineExited(int exitCode)
        {
            if (IsDisposed) return;

            BeginInvoke((MethodInvoker)delegate
            {
                _isRunning = false;
                _elapsedTimer.Stop();
                _cmbMarkets.Enabled = true;
                _btnRerun.Enabled = true;
                _btnStop.Enabled = false;

                ResolveFallbackReportPaths();

                if (_userStopped)
                {
                    _progressBar.BarColor = AccentAmber;
                    _lblStatus.ForeColor = AccentAmber;
                    _lblStatus.Text = "Đã dừng bởi người dùng.";
                    _lblStepDetail.Text = "Bấm \"Chạy lại\" nếu muốn chạy lại quy trình.";
                    _pixelStage.SetState(AgentAnimState.Stopped, "Đã dừng bởi người dùng.", "STANDBY MODE");
                }
                else if (exitCode == 0)
                {
                    SetActiveStep(4);
                    _progressBar.BarColor = AccentGreen;
                    _progressBar.Value = 100;
                    _lblStatus.ForeColor = AccentGreen;
                    _lblStatus.Text = "Hoàn tất Daily Market Research (100%)!";
                    _lblStepDetail.Text = string.Format("Hoàn thành lúc {0:HH:mm:ss}. Có thể mở báo cáo (.md / .csv) bên dưới.", DateTime.Now);
                    _pixelStage.SetState(AgentAnimState.Completed, "Hoàn tất Daily Market Research!", "100% SYNCED");
                }
                else
                {
                    _progressBar.BarColor = AccentRed;
                    _lblStatus.ForeColor = AccentRed;
                    _lblStatus.Text = string.Format("Kết thúc với mã lỗi {0}", exitCode);
                    _lblStepDetail.Text = "Kiểm tra chi tiết log phía trên.";
                    _pixelStage.SetState(AgentAnimState.Error, string.Format("Kết thúc với mã lỗi {0}", exitCode), string.Format("EXIT CODE {0}", exitCode));
                }
            });
        }

        private void ResolveFallbackReportPaths()
        {
            string today = DateTime.Now.ToString("yyyy-MM-dd");
            string reportsDir = Path.Combine(_projectDir, "reports");
            if (string.IsNullOrEmpty(_latestMdPath))
            {
                string candidate = Path.Combine(reportsDir, today + ".md");
                if (File.Exists(candidate)) _latestMdPath = candidate;
            }
            if (string.IsNullOrEmpty(_latestCsvPath))
            {
                string candidate = Path.Combine(reportsDir, today + ".csv");
                if (File.Exists(candidate)) _latestCsvPath = candidate;
            }
            _btnOpenMd.Enabled = !string.IsNullOrEmpty(_latestMdPath) && File.Exists(_latestMdPath);
            _btnOpenCsv.Enabled = !string.IsNullOrEmpty(_latestCsvPath) && File.Exists(_latestCsvPath);
        }

        private void AppendLog(string text, Color color)
        {
            _txtLog.SelectionStart = _txtLog.TextLength;
            _txtLog.SelectionLength = 0;
            _txtLog.SelectionColor = color;
            _txtLog.AppendText(text);
            _txtLog.SelectionColor = _txtLog.ForeColor;
            _txtLog.ScrollToCaret();
        }

        private static void OpenFileSafe(string filePath)
        {
            if (string.IsNullOrEmpty(filePath) || !File.Exists(filePath)) return;
            try
            {
                Process.Start(new ProcessStartInfo(filePath) { UseShellExecute = true });
            }
            catch (Exception ex)
            {
                MessageBox.Show(ex.Message, "Không thể mở file", MessageBoxButtons.OK, MessageBoxIcon.Warning);
            }
        }

        private void StopActiveProcess()
        {
            if (!_isRunning || _activeProcess == null) return;
            _userStopped = true;
            try
            {
                if (!_activeProcess.HasExited)
                {
                    ProcessStartInfo killPsi = new ProcessStartInfo();
                    killPsi.FileName = "taskkill.exe";
                    killPsi.Arguments = string.Format("/PID {0} /T /F", _activeProcess.Id);
                    killPsi.CreateNoWindow = true;
                    killPsi.UseShellExecute = false;
                    Process killer = Process.Start(killPsi);
                    if (killer != null) killer.WaitForExit(3000);
                }
            }
            catch
            {
                // Ignore cleanup errors on exit
            }
        }

        internal static string ResolveProjectDirectory()
        {
            string exeDir = AppDomain.CurrentDomain.BaseDirectory.TrimEnd('\\');
            if (File.Exists(Path.Combine(exeDir, "package.json")))
            {
                return exeDir;
            }
            if (Directory.Exists(DefaultProjectDir) && File.Exists(Path.Combine(DefaultProjectDir, "package.json")))
            {
                return DefaultProjectDir;
            }
            return exeDir;
        }
    }

    internal static class Program
    {
        [STAThread]
        private static int Main(string[] args)
        {
            string projectDir = MainForm.ResolveProjectDirectory();
            bool demoMode = false;
            for (int i = 0; i < args.Length; i++)
            {
                if (string.Equals(args[i], "--verify", StringComparison.OrdinalIgnoreCase))
                {
                    bool ok = File.Exists(Path.Combine(projectDir, "package.json"));
                    Console.WriteLine(string.Format("VERIFY_OK={0};PROJECT_DIR={1}", ok, projectDir));
                    return ok ? 0 : 1;
                }
                if (string.Equals(args[i], "--demo", StringComparison.OrdinalIgnoreCase))
                {
                    demoMode = true;
                }
            }

            NativeMethods.SetProcessDPIAware();
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new MainForm(projectDir, demoMode));
            return 0;
        }
    }
}
