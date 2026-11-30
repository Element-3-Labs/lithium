using Windows.ApplicationModel.Activation;
using Windows.UI.ViewManagement;
using Windows.UI.Xaml;
using Windows.UI.Xaml.Controls;

namespace Lithium
{
    sealed partial class App : Application
    {
        public App()
        {
            InitializeComponent();
            // The controller drives focus in the web UI (D-pad), not a mouse cursor.
            RequiresPointerMode = ApplicationRequiresPointerMode.WhenRequested;
        }

        protected override void OnLaunched(LaunchActivatedEventArgs args)
        {
            // Use the whole TV screen, not the TV-safe area: the web UI's TV mode keeps its own margins.
            ApplicationView.GetForCurrentView().SetDesiredBoundsMode(ApplicationViewBoundsMode.UseCoreWindow);
            if (!(Window.Current.Content is Frame frame))
            {
                frame = new Frame();
                Window.Current.Content = frame;
            }
            if (frame.Content == null) frame.Navigate(typeof(MainPage), args.Arguments);
            Window.Current.Activate();
        }
    }
}
