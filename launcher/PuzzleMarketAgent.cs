using System;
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

        private Process _activeProcess;
        private DateTime _runStartedAt;
        private bool _isRunning;
        private bool _userStopped;
        private string _latestMdPath;
        private string _latestCsvPath;
        private int _currentCountryIndex;
        private int _totalCountries = 3;

        public MainForm(string projectDir)
        {
            _projectDir = projectDir;

            Text = "Puzzle Market Agent — Daily Research";
            Size = new Size(920, 680);
            MinimumSize = new Size(780, 560);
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

            Shown += delegate { StartDailyPipeline(); };
            FormClosing += delegate { StopActiveProcess(); };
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
                _lblStepDetail.Text = string.Format("Bước 1/4: Đang cào Google Play ({0}/{1})...", _currentCountryIndex, _totalCountries);
            }
            else if (line.Contains("[Google Play] Done"))
            {
                int pct = Math.Min(60, 6 + ((_currentCountryIndex - 1) * slicePerCountry) + (slicePerCountry / 2));
                _progressBar.Value = Math.Max(_progressBar.Value, pct);
            }
            else if (line.Contains("[App Store] Crawling market="))
            {
                SetActiveStep(0);
                _lblStepDetail.Text = string.Format("Bước 1/4: Đang cào App Store ({0}/{1})...", _currentCountryIndex, _totalCountries);
            }
            else if (line.Contains("[App Store] Done"))
            {
                int pct = Math.Min(62, 6 + (_currentCountryIndex * slicePerCountry));
                _progressBar.Value = Math.Max(_progressBar.Value, pct);
            }
            else if (line.Contains("[AI] Running Sub-genre"))
            {
                SetActiveStep(1);
                _progressBar.Value = Math.Max(_progressBar.Value, 65);
                _lblStepDetail.Text = "Bước 2/4: AI Gemini đang phân loại sub-genre & phân tích review...";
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
                    _lblStepDetail.Text = string.Format("Bước 2/4: Phân tích AI ({0}/{1})...", cur, tot);
                }
            }
            else if (line.Contains("[AI] Summary:") || line.Contains("[AI] Bỏ qua"))
            {
                SetActiveStep(2);
                _progressBar.Value = Math.Max(_progressBar.Value, 85);
                _lblStepDetail.Text = "Bước 3/4: Đang tổng hợp chỉ số & xuất báo cáo Markdown/CSV...";
            }
            else if (line.Contains("PUZZLE MARKET AGENT REPORT"))
            {
                SetActiveStep(2);
                _progressBar.Value = Math.Max(_progressBar.Value, 90);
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
                    _lblStepDetail.Text = "Bước 4/4: Đang gửi báo cáo qua Telegram & Google Sheets...";
                }
            }
            else if (line.Contains("[Telegram]") || line.Contains("[GoogleSheets]"))
            {
                SetActiveStep(3);
                _progressBar.Value = Math.Max(_progressBar.Value, 97);
            }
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
                }
                else if (exitCode == 0)
                {
                    SetActiveStep(4);
                    _progressBar.BarColor = AccentGreen;
                    _progressBar.Value = 100;
                    _lblStatus.ForeColor = AccentGreen;
                    _lblStatus.Text = "Hoàn tất Daily Market Research (100%)!";
                    _lblStepDetail.Text = string.Format("Hoàn thành lúc {0:HH:mm:ss}. Có thể mở báo cáo (.md / .csv) bên dưới.", DateTime.Now);
                }
                else
                {
                    _progressBar.BarColor = AccentRed;
                    _lblStatus.ForeColor = AccentRed;
                    _lblStatus.Text = string.Format("Kết thúc với mã lỗi {0}", exitCode);
                    _lblStepDetail.Text = "Kiểm tra chi tiết log phía trên.";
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
            for (int i = 0; i < args.Length; i++)
            {
                if (string.Equals(args[i], "--verify", StringComparison.OrdinalIgnoreCase))
                {
                    bool ok = File.Exists(Path.Combine(projectDir, "package.json"));
                    Console.WriteLine(string.Format("VERIFY_OK={0};PROJECT_DIR={1}", ok, projectDir));
                    return ok ? 0 : 1;
                }
            }

            NativeMethods.SetProcessDPIAware();
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);
            Application.Run(new MainForm(projectDir));
            return 0;
        }
    }
}
