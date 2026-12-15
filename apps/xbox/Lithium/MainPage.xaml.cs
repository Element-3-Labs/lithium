using System;
using System.IO;
using System.Reflection;
using Microsoft.Web.WebView2.Core;
using Windows.ApplicationModel;
using Windows.UI.Core;
using Windows.UI.Xaml;
using Windows.UI.Xaml.Controls;

namespace Lithium
{
    /// <summary>The web UI in WebView2, from the app package (virtual host https://lithium.app/).</summary>
    public sealed partial class MainPage : Page
    {
        private const string Host = "lithium.app";

        public MainPage()
        {
            InitializeComponent();
            Loaded += OnLoaded;
            // The system Back: back in the web UI, unless it's the controller's B, which shell.js times (held, it quits).
            SystemNavigationManager.GetForCurrentView().BackRequested += OnBack;
        }

        private async void OnLoaded(object sender, RoutedEventArgs e)
        {
            await View.EnsureCoreWebView2Async();
            CoreWebView2 core = View.CoreWebView2;
            core.Settings.AreDevToolsEnabled = false;
            core.Settings.AreDefaultContextMenusEnabled = false;
            core.Settings.IsZoomControlEnabled = false;
            string web = Path.Combine(Package.Current.InstalledLocation.Path, "web");
            core.SetVirtualHostNameToFolderMapping(Host, web, CoreWebView2HostResourceAccessKind.DenyCors);
            await core.AddScriptToExecuteOnDocumentCreatedAsync(Shell());
            // The page can't leave the app: other addresses open nowhere.
            core.NewWindowRequested += (_, args) => args.Handled = true;
            core.NavigationStarting += (_, args) => args.Cancel = !args.Uri.StartsWith($"https://{Host}/");
            core.WebMessageReceived += (_, args) =>
            {
                if (args.TryGetWebMessageAsString() == "exit") Application.Current.Exit();
            };
            core.Navigate($"https://{Host}/index.html");
        }

        private async void OnBack(object sender, BackRequestedEventArgs e)
        {
            e.Handled = true;
            if (View.CoreWebView2 != null) await View.CoreWebView2.ExecuteScriptAsync("window.lithiumSystemBack && window.lithiumSystemBack()");
        }

        private static string Shell()
        {
            using Stream stream = Assembly.GetExecutingAssembly().GetManifestResourceStream("Lithium.shell.js");
            using StreamReader reader = new StreamReader(stream);
            return reader.ReadToEnd();
        }
    }
}
